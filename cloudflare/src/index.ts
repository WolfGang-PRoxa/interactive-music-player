// Service de compte et de synchronisation d'Interactive Music Player (https://imp.romainpiau.dev).
//
// Connexion (navigateur, avec un compte GitHub ou Google) :
//   GET  /v1/auth/login?provider=github|google&port=&nonce=&device=[&choose=1]
//                                  lancée par IMP : renvoie vers la page d'autorisation du fournisseur
//   GET  /v1/auth/callback/github  retour de GitHub ┐ vérifient le compte, puis renvoient vers le petit serveur local
//   GET  /v1/auth/callback/google  retour de Google ┘ d'IMP (http://127.0.0.1:<port>/sync/callback?code=&nonce=)
//   POST /v1/auth/exchange         { code, nonce } → { token, account, device } (code à usage unique, 5 minutes)
//                                  liaison : → { linked, account, identities } (Bearer du poste qui a lancé la liaison)
// Un compte peut avoir plusieurs identités (un compte GitHub, un compte Google) : chacune y mène.
// IMP (Authorization: Bearer <clé du poste>) :
//   GET    /v1/account             compte, identités, espace utilisé, postes connectés
//   POST   /v1/auth/link           { provider, port, nonce } → { url } : page de connexion qui rattache une autre
//                                  identité au compte (même retour que la connexion, puis échange du code)
//   DELETE /v1/identities/:id      retire une identité du compte (jamais la dernière)
//   POST   /v1/auth/logout         déconnecte ce poste
//   DELETE /v1/devices/:id         déconnecte un autre poste du compte
//   GET    /v1/items               éléments du compte (clé, empreinte SHA-256, taille, version)
//   GET    /v1/blobs/:hash         contenu d'un élément (JSON)
//   PUT    /v1/items?key=&base=&hash=   envoie un élément (corps : son JSON) ; base : empreinte que le poste croit être
//                                  celle du service (vide : élément absent) ; sinon 409
//   DELETE /v1/items?key=&base=    supprime un élément (son contenu est gardé 30 jours)
// Administrateur (Authorization: Bearer <ADMIN_TOKEN>) :
//   GET  /v1/admin/accounts        liste des comptes
//   POST /v1/admin/accounts/:id    { blocked?: raison | null, quota?: octets | null }
// GET /v1/health                   état du service et fournisseurs de connexion disponibles
// GET /privacy                     règles de confidentialité (lien de l'écran de consentement Google)
//
// Le service ne garde que l'identifiant et le nom des identités (login GitHub ou adresse Google), le nom donné à chaque
// poste et les données synchronisées. L'accès obtenu pendant la connexion sert une seule fois, à lire l'identité du
// compte, puis il est révoqué.

import { homePage, privacyPage } from './privacy.ts';
import {
  accountId,
  accountIdValid,
  deviceName,
  equal,
  googleIdentity,
  hashValid,
  identityIdValid,
  itemKeyValid,
  nonceValid,
  portValid,
  type Provider,
  providerValid,
  type State,
  random,
  readState,
  sha256,
  signState,
} from './tools.ts';

export interface Env {
  DB: D1Database;
  DATA: R2Bucket;
  // Identifiants des applications OAuth : secrets Wrangler (aucun fournisseur configuré : connexion indisponible).
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  STATE_SECRET: string;
  ADMIN_TOKEN?: string;
  DEFAULT_QUOTA: string;
  MAX_SIZE: string;
  // « 1 » seulement en développement (.dev.vars) : connexion d'essai sans fournisseur.
  TEST?: string;
}

const SERVICE = 'imp-sync';
const VERSION = '1.0.0';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const RETENTION_DAYS = 30;
const LOCAL_PATH = '/sync/callback';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
const failure = (status: number, message: string, extra: Record<string, unknown> = {}) =>
  json({ error: message, ...extra }, status);

const now = () => new Date().toISOString();
const contentKey = (account: string, hash: string) => `c/${account}/${hash}`;

/** Fournisseurs de connexion configurés (identifiant et secret présents). */
function configured(env: Env): Provider[] {
  const list: Provider[] = [];
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) list.push('github');
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) list.push('google');
  return list;
}

/** Fournisseurs proposés ; en essai (TEST=1), ceux qui ne sont pas configurés connectent un compte d'essai. */
const providers = (env: Env): Provider[] => (env.TEST === '1' ? ['github', 'google'] : configured(env));

const PROVIDER_NAMES: Record<Provider, string> = { github: 'GitHub', google: 'Google' };

// Page affichée dans le navigateur pendant la connexion (en cas de problème seulement : sinon, IMP répond).
function page(title: string, text: string, status = 400): Response {
  const escape = (s: string) =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Interactive Music Player</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a090f;color:#e4e4e7;
font:16px system-ui,'Segoe UI',sans-serif}main{max-width:32rem;margin:24px;padding:28px 32px;border-radius:18px;background:#16141f;
box-shadow:0 12px 40px rgba(0,0,0,.45)}h1{margin:0 0 12px;color:#b073ff;font-size:1.3rem}p{margin:0;line-height:1.5}</style>
<main><h1>${escape(title)}</h1><p>${escape(text)}</p></main></html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

// ----- Connexion -----

const callbackUrl = (url: URL, provider: Provider) => `${url.origin}/v1/auth/callback/${provider}`;

async function startSignIn(url: URL, env: Env): Promise<Response> {
  const provider = url.searchParams.get('provider') || 'github';
  if (!providerValid(provider) || !providers(env).includes(provider) || !env.STATE_SECRET)
    return page(
      'Sign-in unavailable',
      providerValid(provider)
        ? `Signing in with ${PROVIDER_NAMES[provider]} is not set up on the sync service yet.`
        : 'Unknown sign-in provider.',
      503,
    );
  const port = Number(url.searchParams.get('port'));
  const nonce = url.searchParams.get('nonce');
  if (!portValid(port) || !nonceValid(nonce))
    return page('Sign-in failed', 'Invalid sign-in request: start signing in again from Interactive Music Player.');
  const state = await signState(
    { provider, port, nonce, device: deviceName(url.searchParams.get('device')), expire: Date.now() + 10 * MINUTE },
    env.STATE_SECRET,
  );
  if (env.TEST === '1' && !configured(env).includes(provider)) {
    // Essai sans fournisseur : compte d'essai, retour direct vers IMP.
    const n = Number(url.searchParams.get('test') || 1);
    return finishSignIn(
      env,
      { id: provider === 'github' ? accountId('github', n) : accountId('google', `test-${n}`), name: `test-${n}` },
      (await readState(state, env.STATE_SECRET)) as State,
    );
  }
  return Response.redirect(providerUrl(url, env, provider, state, url.searchParams.get('choose') === '1'), 302);
}

/** Page d'autorisation du fournisseur, qui revient sur /v1/auth/callback/<fournisseur> avec l'état signé. */
function providerUrl(url: URL, env: Env, provider: Provider, state: string, choose: boolean): string {
  if (env.TEST === '1' && !configured(env).includes(provider)) {
    // Essai sans fournisseur (liaison) : retour direct, avec un code qui désigne une identité d'essai.
    const callback = new URL(callbackUrl(url, provider));
    callback.searchParams.set('state', state);
    callback.searchParams.set('code', `test-${Number(url.searchParams.get('test')) || 2}`);
    return callback.toString();
  }
  let target: URL;
  if (provider === 'github') {
    target = new URL('https://github.com/login/oauth/authorize');
    target.searchParams.set('client_id', env.GITHUB_CLIENT_ID as string);
    target.searchParams.set('allow_signup', 'true');
    if (choose) target.searchParams.set('prompt', 'select_account');
  } else {
    target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    target.searchParams.set('client_id', env.GOOGLE_CLIENT_ID as string);
    target.searchParams.set('response_type', 'code');
    target.searchParams.set('scope', 'openid email');
    target.searchParams.set('access_type', 'online');
    if (choose) target.searchParams.set('prompt', 'select_account');
  }
  target.searchParams.set('redirect_uri', callbackUrl(url, provider));
  target.searchParams.set('state', state);
  return target.toString();
}

/** « Lier un compte… » : comme la connexion, mais l'identité obtenue sera rattachée au compte de ce poste. */
async function startLink(req: Request, url: URL, env: Env, s: Session): Promise<Response> {
  const body = (await req.json().catch(() => null)) as {
    provider?: unknown;
    port?: unknown;
    nonce?: unknown;
    device?: unknown;
  } | null;
  if (!body || !providerValid(body.provider) || !portValid(body.port) || !nonceValid(body.nonce))
    return failure(400, 'Invalid request.');
  if (!providers(env).includes(body.provider) || !env.STATE_SECRET)
    return failure(503, `Signing in with ${PROVIDER_NAMES[body.provider]} is not available.`);
  const state = await signState(
    {
      provider: body.provider,
      port: body.port,
      nonce: body.nonce,
      device: deviceName(body.device),
      expire: Date.now() + 10 * MINUTE,
      link: s.account,
    },
    env.STATE_SECRET,
  );
  return json({ url: providerUrl(url, env, body.provider, state, true) });
}

interface Identity {
  id: string; // identifiant du compte du service (« github:123 », « google:… »)
  name: string; // login GitHub ou adresse Google
}

/** Échange le code de GitHub, lit l'identité du compte, puis révoque l'accès obtenu. */
async function githubIdentity(code: string, url: URL, env: Env, ctx: ExecutionContext): Promise<Identity> {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': SERVICE },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: callbackUrl(url, 'github'),
    }),
  });
  const token = (await response.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!token.access_token) throw new Error(token.error_description || 'GitHub refused the sign-in.');
  const access = token.access_token;
  const answer = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${access}`, Accept: 'application/vnd.github+json', 'User-Agent': SERVICE },
  });
  const user = (await answer.json().catch(() => ({}))) as { id?: unknown; login?: unknown };
  // L'accès à GitHub n'a servi qu'à lire l'identité : il est révoqué aussitôt.
  ctx.waitUntil(
    fetch(`https://api.github.com/applications/${env.GITHUB_CLIENT_ID}/token`, {
      method: 'DELETE',
      headers: {
        Authorization: `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': SERVICE,
      },
      body: JSON.stringify({ access_token: access }),
    }).catch(() => {}),
  );
  if (!answer.ok || typeof user.id !== 'number' || typeof user.login !== 'string')
    throw new Error('GitHub did not give the account identity.');
  return { id: accountId('github', user.id), name: user.login };
}

/** Échange le code de Google, lit l'identité dans le jeton d'identité, puis révoque l'accès obtenu. */
async function googleIdentityFromCode(code: string, url: URL, env: Env, ctx: ExecutionContext): Promise<Identity> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID as string,
      client_secret: env.GOOGLE_CLIENT_SECRET as string,
      code,
      grant_type: 'authorization_code',
      redirect_uri: callbackUrl(url, 'google'),
    }),
  });
  const token = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    id_token?: string;
    error_description?: string;
  };
  if (token.access_token)
    ctx.waitUntil(
      fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: token.access_token }),
      }).catch(() => {}),
    );
  if (!response.ok || !token.id_token) throw new Error(token.error_description || 'Google refused the sign-in.');
  const identity = googleIdentity(token.id_token, env.GOOGLE_CLIENT_ID as string);
  if (!identity) throw new Error('Google did not give the account identity.');
  return { id: accountId('google', identity.id), name: identity.name };
}

/** Compte auquel mène une identité ; le crée (identifiant aléatoire) à la première connexion. */
async function accountOf(env: Env, identity: Identity): Promise<string> {
  const when = now();
  const known = await env.DB.prepare('SELECT account FROM identities WHERE id = ?')
    .bind(identity.id)
    .first<{ account: string }>();
  if (known) {
    await env.DB.batch([
      env.DB.prepare('UPDATE identities SET name = ?, seen = ? WHERE id = ?').bind(identity.name, when, identity.id),
      env.DB.prepare('UPDATE accounts SET seen = ? WHERE id = ?').bind(when, known.account),
    ]);
    return known.account;
  }
  const account = random(12);
  // Si la même identité se connecte au même moment ailleurs, la seconde insertion échoue et ce compte n'est pas créé.
  const [identityInsert] = await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO identities (id, account, name, created, seen) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (id) DO NOTHING',
    ).bind(identity.id, account, identity.name, when),
    env.DB.prepare('INSERT INTO accounts (id, name, created, seen) SELECT ?1, ?2, ?3, ?3 WHERE changes() = 1').bind(
      account,
      identity.name,
      when,
    ),
  ]);
  if (identityInsert.meta.changes === 1) return account;
  return accountOf(env, identity);
}

/** Ouvre une session (nouveau poste) sur le compte de l'identité ; renvoie la clé du poste, ou la raison du blocage. */
async function openSession(
  env: Env,
  identity: Identity,
  device: string,
): Promise<{ token: string; device: string; account: string } | { blocked: string }> {
  const account = await accountOf(env, identity);
  const row = await env.DB.prepare('SELECT blocked FROM accounts WHERE id = ?').bind(account).first<{
    blocked: string | null;
  }>();
  if (row?.blocked) return { blocked: row.blocked };
  const token = random(32);
  const id = random(9);
  await env.DB.prepare('INSERT INTO devices (id, account, name, token, created, seen) VALUES (?1, ?2, ?3, ?4, ?5, ?5)')
    .bind(id, account, device, await sha256(token), now())
    .run();
  return { token, device: id, account };
}

async function signInCallback(provider: Provider, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const state = await readState(url.searchParams.get('state'), env.STATE_SECRET);
  if (!state || state.provider !== provider)
    return page(
      'Sign-in expired',
      'This sign-in request has expired or is invalid: start it again from Interactive Music Player.',
    );
  if (url.searchParams.get('error'))
    return page(
      'Sign-in cancelled',
      `Authorization was denied on ${PROVIDER_NAMES[provider]}. You can sign in again from Interactive Music Player.`,
    );
  const code = url.searchParams.get('code');
  const test = env.TEST === '1' && !configured(env).includes(provider) && code?.match(/^test-(\d{1,6})$/);
  if (test) {
    const n = Number(test[1]);
    const id = provider === 'github' ? accountId('github', n) : accountId('google', `test-${n}`);
    return finishSignIn(env, { id, name: `test-${n}` }, state);
  }
  if (!code || !configured(env).includes(provider))
    return page('Sign-in failed', `${PROVIDER_NAMES[provider]} did not return an authorization code.`);
  let identity: Identity;
  try {
    identity =
      provider === 'github'
        ? await githubIdentity(code, url, env, ctx)
        : await googleIdentityFromCode(code, url, env, ctx);
  } catch (e) {
    return page('Sign-in failed', (e as Error).message, 502);
  }
  return finishSignIn(env, identity, state);
}

/** Ouvre la session du poste et renvoie vers IMP avec un code à usage unique (5 minutes). */
async function finishSignIn(env: Env, identity: Identity, state: State): Promise<Response> {
  // Liaison : rien n'est rattaché ici, mais seulement à l'échange du code par le poste qui l'a demandée (le code ne
  // revient qu'au petit serveur local de ce poste, qui seul connaît le nonce).
  let session: { token: string; device: string; account: string };
  if (state.link) session = { token: '', device: '', account: state.link };
  else {
    const opened = await openSession(env, identity, state.device);
    if ('blocked' in opened) return page('Account blocked', `This account cannot use sync: ${opened.blocked}`, 403);
    session = opened;
  }
  const exchange = random(24);
  await env.DB.prepare(
    'INSERT INTO sign_ins (code, nonce, token, account, device, expire, identity, identity_name) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)',
  )
    .bind(
      await sha256(exchange),
      state.nonce,
      session.token,
      session.account,
      session.device,
      new Date(Date.now() + 5 * MINUTE).toISOString(),
      identity.id,
      identity.name,
    )
    .run();
  const local = new URL(`http://127.0.0.1:${state.port}${LOCAL_PATH}`);
  local.searchParams.set('code', exchange);
  local.searchParams.set('nonce', state.nonce);
  return Response.redirect(local.toString(), 302);
}

const providerOf = (identity: string) => identity.split(':')[0] as Provider;

/** Compte tel qu'IMP le connaît : son identifiant, et l'identité (fournisseur, nom) qui a servi à se connecter. */
const publicAccount = (id: string, identity: string, name: string) => ({
  id,
  identity,
  provider: providerOf(identity),
  name,
});

async function identitiesOf(env: Env, account: string) {
  const rows = await env.DB.prepare(
    'SELECT id, name, created, seen FROM identities WHERE account = ? ORDER BY created, id',
  )
    .bind(account)
    .all<{ id: string; name: string; created: string; seen: string }>();
  return rows.results.map((r) => ({ ...r, provider: providerOf(r.id) }));
}

const itemCount = async (env: Env, account: string) =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM items WHERE account = ?').bind(account).first<{ n: number }>())?.n ??
  0;

/**
 * Rattache une identité au compte. Si elle mène déjà à un autre compte, celui-ci est fondu dans le compte s'il ne
 * contient aucune donnée (ses identités et ses postes passent au compte) ; sinon, la liaison est refusée.
 */
async function attachIdentity(env: Env, account: string, identity: Identity): Promise<Response | null> {
  const when = now();
  const name = PROVIDER_NAMES[providerOf(identity.id)];
  const known = await env.DB.prepare(
    'SELECT i.account, a.blocked FROM identities i LEFT JOIN accounts a ON a.id = i.account WHERE i.id = ?',
  )
    .bind(identity.id)
    .first<{ account: string; blocked: string | null }>();
  if (!known) {
    await env.DB.prepare(
      'INSERT INTO identities (id, account, name, created, seen) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (id) DO NOTHING',
    )
      .bind(identity.id, account, identity.name, when)
      .run();
    const owner = await env.DB.prepare('SELECT account FROM identities WHERE id = ?')
      .bind(identity.id)
      .first<{ account: string }>();
    return owner?.account === account ? null : attachIdentity(env, account, identity);
  }
  if (known.account === account) {
    await env.DB.prepare('UPDATE identities SET name = ?, seen = ? WHERE id = ?')
      .bind(identity.name, when, identity.id)
      .run();
    return null;
  }
  if (known.blocked)
    return failure(403, `This ${name} account is linked to a blocked account: it cannot be added.`, {
      code: 'blocked',
    });
  if ((await itemCount(env, known.account)) > 0)
    return failure(
      409,
      `This ${name} account (${identity.name}) already leads to another Interactive Music Player account that contains data: it cannot be added to this one.`,
      { code: 'identity-used' },
    );
  // L'autre compte est vide : il disparaît, ses identités et ses postes rejoignent ce compte.
  await env.DB.batch([
    env.DB.prepare('UPDATE identities SET account = ?1 WHERE account = ?2').bind(account, known.account),
    env.DB.prepare('UPDATE identities SET name = ?, seen = ? WHERE id = ?').bind(identity.name, when, identity.id),
    env.DB.prepare('UPDATE devices SET account = ?1 WHERE account = ?2').bind(account, known.account),
    env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(known.account),
  ]);
  return null;
}

async function exchangeCode(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { code?: unknown; nonce?: unknown } | null;
  if (!body || typeof body.code !== 'string' || !nonceValid(body.nonce)) return failure(400, 'Invalid request.');
  const key = await sha256(body.code);
  const row = await env.DB.prepare(
    'SELECT s.nonce, s.token, s.device, s.expire, s.identity, s.identity_name, d.name AS device_name, s.account, a.name AS account_name FROM sign_ins s LEFT JOIN devices d ON d.id = s.device LEFT JOIN accounts a ON a.id = s.account WHERE s.code = ?',
  )
    .bind(key)
    .first<{
      nonce: string;
      token: string;
      device: string;
      expire: string;
      identity: string | null;
      identity_name: string | null;
      device_name: string | null;
      account: string;
      account_name: string | null;
    }>();
  await env.DB.prepare('DELETE FROM sign_ins WHERE code = ?').bind(key).run();
  if (!row || !equal(row.nonce, body.nonce) || row.expire < now())
    return failure(400, 'Unknown or expired sign-in code: sign in again.');
  // Connexion commencée avant la table des identités : le compte porte l'identifiant de son identité.
  const identity = { id: row.identity || row.account, name: row.identity_name || row.account_name || '' };
  if (!row.token) {
    // Liaison : seul le poste connecté au compte qui l'a demandée peut la terminer.
    const s = await session(req, env);
    if (s instanceof Response) return s;
    if (s.account !== row.account) return failure(400, 'Unknown or expired sign-in code: sign in again.');
    const refused = await attachIdentity(env, s.account, identity);
    if (refused) return refused;
    return json({
      linked: true,
      account: publicAccount(s.account, identity.id, identity.name),
      identities: await identitiesOf(env, s.account),
    });
  }
  return json({
    token: row.token,
    account: publicAccount(row.account, identity.id, identity.name),
    device: { id: row.device, name: row.device_name },
  });
}

/** Retire une identité du compte ; la dernière reste (le compte ne serait plus joignable). */
async function detachIdentity(id: string, env: Env, s: Session): Promise<Response> {
  const list = await identitiesOf(env, s.account);
  if (!list.some((i) => i.id === id)) return failure(404, 'Unknown identity for this account.');
  if (list.length < 2)
    return failure(409, 'This is the only way to sign in to this account: it cannot be removed.', {
      code: 'last-identity',
    });
  await env.DB.prepare('DELETE FROM identities WHERE id = ? AND account = ?').bind(id, s.account).run();
  return accountInfo(env, s);
}

// ----- Poste connecté -----

interface Session {
  device: string;
  account: string;
  name: string;
  quota: number;
}

async function session(req: Request, env: Env): Promise<Session | Response> {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)$/);
  if (!m) return failure(401, 'Sign-in required.', { code: 'signin' });
  const row = await env.DB.prepare(
    'SELECT d.id, d.seen, a.id AS account, a.name, a.quota, a.blocked FROM devices d JOIN accounts a ON a.id = d.account WHERE d.token = ?',
  )
    .bind(await sha256(m[1]))
    .first<{ id: string; seen: string; account: string; name: string; quota: number | null; blocked: string | null }>();
  if (!row) return failure(401, 'This computer was disconnected from the sync service.', { code: 'signin' });
  if (row.blocked)
    return failure(403, `This account can no longer use sync: ${row.blocked}`, {
      code: 'blocked',
      reason: row.blocked,
    });
  if (Date.now() - Date.parse(row.seen) > 60 * MINUTE) {
    const when = now();
    await env.DB.batch([
      env.DB.prepare('UPDATE devices SET seen = ? WHERE id = ?').bind(when, row.id),
      env.DB.prepare('UPDATE accounts SET seen = ? WHERE id = ?').bind(when, row.account),
    ]);
  }
  return {
    device: row.id,
    account: row.account,
    name: row.name,
    quota: row.quota ?? (Number(env.DEFAULT_QUOTA) || 500 * 1024 ** 2),
  };
}

const used = async (env: Env, account: string) =>
  (
    await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM items WHERE account = ?')
      .bind(account)
      .first<{ n: number }>()
  )?.n ?? 0;

async function accountInfo(env: Env, s: Session): Promise<Response> {
  const devices = await env.DB.prepare(
    'SELECT id, name, created, seen FROM devices WHERE account = ? ORDER BY seen DESC',
  )
    .bind(s.account)
    .all<{ id: string; name: string; created: string; seen: string }>();
  return json({
    account: { id: s.account, name: s.name },
    identities: await identitiesOf(env, s.account),
    device: s.device,
    quota: s.quota,
    used: await used(env, s.account),
    devices: devices.results,
  });
}

async function listItems(env: Env, s: Session): Promise<Response> {
  const [account, rows] = await env.DB.batch([
    env.DB.prepare('SELECT version FROM accounts WHERE id = ?').bind(s.account),
    env.DB.prepare('SELECT key, hash, size, version, modified FROM items WHERE account = ? ORDER BY key').bind(
      s.account,
    ),
  ]);
  return json({
    version: (account.results[0] as { version: number } | undefined)?.version ?? 0,
    items: rows.results,
  });
}

async function blob(hash: string, env: Env, s: Session): Promise<Response> {
  const known = await env.DB.prepare('SELECT 1 AS ok FROM contents WHERE account = ? AND hash = ?')
    .bind(s.account, hash)
    .first();
  const object = known ? await env.DATA.get(contentKey(s.account, hash)) : null;
  if (!object) return failure(404, 'Content not found.');
  return new Response(object.body, {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Hash': hash },
  });
}

/**
 * Fait pointer `key` vers un contenu déjà rangé (hash) ou le supprime (hash null), si l'élément du service est toujours
 * celui que le poste croit (base, '' pour absent). Renvoie la nouvelle version, ou null (conflit). Toutes les
 * instructions passent dans une seule transaction D1 : la vérification de `base` et l'écriture aussi.
 */
async function link(
  env: Env,
  s: Session,
  key: string,
  base: string,
  hash: string | null,
  size: number,
): Promise<number | null> {
  const when = now();
  const check = env.DB.prepare(
    "UPDATE accounts SET version = version + 1 WHERE id = ?1 AND COALESCE((SELECT hash FROM items WHERE account = ?1 AND key = ?2), '') = ?3",
  ).bind(s.account, key, base);
  const write = hash
    ? env.DB.prepare(
        'INSERT INTO items (account, key, hash, size, version, modified, device) SELECT ?1, ?2, ?3, ?4, version, ?5, ?6 FROM accounts WHERE id = ?1 AND changes() = 1 ON CONFLICT (account, key) DO UPDATE SET hash = excluded.hash, size = excluded.size, version = excluded.version, modified = excluded.modified, device = excluded.device',
      ).bind(s.account, key, hash, size, when, s.device)
    : env.DB.prepare('DELETE FROM items WHERE account = ?1 AND key = ?2 AND changes() = 1').bind(s.account, key);
  // L'ancien contenu n'est plus utilisé par aucun élément : il est effacé après 30 jours (cron).
  const orphan = env.DB.prepare(
    "UPDATE contents SET orphan = ?3 WHERE account = ?1 AND hash = ?2 AND ?2 <> '' AND orphan IS NULL AND NOT EXISTS (SELECT 1 FROM items WHERE account = ?1 AND hash = ?2)",
  ).bind(s.account, base, when);
  const statements = [check, write, orphan];
  if (hash)
    statements.unshift(
      env.DB.prepare('UPDATE contents SET orphan = NULL WHERE account = ? AND hash = ?').bind(s.account, hash),
    );
  const results = await env.DB.batch(statements);
  if (results[statements.indexOf(write)].meta.changes !== 1) return null;
  const v = await env.DB.prepare('SELECT version FROM accounts WHERE id = ?')
    .bind(s.account)
    .first<{ version: number }>();
  return v?.version ?? 0;
}

const conflict = async (env: Env, s: Session, key: string) => {
  const current = await env.DB.prepare('SELECT hash FROM items WHERE account = ? AND key = ?')
    .bind(s.account, key)
    .first<{ hash: string }>();
  return failure(409, 'This element changed on the service since this computer last synced.', {
    code: 'conflict',
    current: current?.hash ?? null,
  });
};

const tooLarge = (max: number) =>
  failure(413, `Element too large (${Math.round(max / 1024 ** 2)} MB at most).`, { code: 'size' });

async function putItem(req: Request, url: URL, env: Env, s: Session): Promise<Response> {
  const key = url.searchParams.get('key');
  const base = url.searchParams.get('base') ?? '';
  const hash = url.searchParams.get('hash');
  if (!itemKeyValid(key)) return failure(400, 'Element key refused.');
  if (base && !hashValid(base)) return failure(400, 'Invalid base hash.');
  if (!hashValid(hash)) return failure(400, 'Invalid hash.');
  const max = Number(env.MAX_SIZE) || 60 * 1024 ** 2;
  if (Number(req.headers.get('Content-Length')) > max) return tooLarge(max);

  const current = await env.DB.prepare('SELECT hash, size FROM items WHERE account = ? AND key = ?')
    .bind(s.account, key)
    .first<{ hash: string; size: number }>();
  if ((current?.hash ?? '') !== base) return conflict(env, s, key);

  const data = await req.arrayBuffer();
  if (data.byteLength > max) return tooLarge(max);
  if ((await sha256(data)) !== hash) return failure(400, 'The content received does not match its hash.');
  const free = s.quota - (await used(env, s.account)) + (current?.size ?? 0);
  if (data.byteLength > free)
    return failure(413, 'The sync space of this account is full.', { code: 'quota', quota: s.quota });

  const stored = await env.DB.prepare('SELECT 1 AS ok FROM contents WHERE account = ? AND hash = ?')
    .bind(s.account, hash)
    .first();
  if (!stored) {
    await env.DATA.put(contentKey(s.account, hash), data);
    await env.DB.prepare(
      'INSERT INTO contents (account, hash, size, orphan) VALUES (?, ?, ?, NULL) ON CONFLICT (account, hash) DO UPDATE SET orphan = NULL',
    )
      .bind(s.account, hash, data.byteLength)
      .run();
  }
  const version = await link(env, s, key, base, hash, data.byteLength);
  if (version === null) return conflict(env, s, key);
  return json({ key, hash, version });
}

async function deleteItem(url: URL, env: Env, s: Session): Promise<Response> {
  const key = url.searchParams.get('key');
  const base = url.searchParams.get('base') ?? '';
  if (!itemKeyValid(key)) return failure(400, 'Element key refused.');
  if (!hashValid(base)) return failure(400, 'Invalid base hash.');
  const version = await link(env, s, key, base, null, 0);
  if (version === null) return conflict(env, s, key);
  return json({ key, hash: null, version });
}

// ----- Administrateur -----

function isAdmin(req: Request, env: Env): boolean {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)$/);
  return Boolean(env.ADMIN_TOKEN && m && equal(m[1], env.ADMIN_TOKEN));
}

async function admin(req: Request, path: string, env: Env): Promise<Response> {
  if (!isAdmin(req, env)) return failure(401, 'Access denied.');
  if (path === '/v1/admin/accounts' && req.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT a.id, a.name, a.created, a.seen, a.quota, a.blocked,
         (SELECT COALESCE(SUM(size), 0) FROM items i WHERE i.account = a.id) AS used,
         (SELECT COUNT(*) FROM devices d WHERE d.account = a.id) AS devices,
         (SELECT GROUP_CONCAT(i.id || ' ' || i.name, ', ') FROM identities i WHERE i.account = a.id) AS identities
       FROM accounts a ORDER BY a.seen DESC`,
    ).all();
    return json({ defaultQuota: Number(env.DEFAULT_QUOTA), accounts: rows.results });
  }
  const m = path.match(/^\/v1\/admin\/accounts\/([^/]+)$/);
  const id = m ? decodeURIComponent(m[1]) : null;
  if (accountIdValid(id) && req.method === 'POST') {
    const body = (await req.json().catch(() => null)) as { blocked?: unknown; quota?: unknown } | null;
    if (!body) return failure(400, 'JSON expected.');
    if (body.blocked !== undefined) {
      if (body.blocked !== null && typeof body.blocked !== 'string') return failure(400, 'blocked: text or null.');
      await env.DB.prepare('UPDATE accounts SET blocked = ? WHERE id = ?')
        .bind(body.blocked ? String(body.blocked).slice(0, 300) : null, id)
        .run();
    }
    if (body.quota !== undefined) {
      if (body.quota !== null && !(Number.isInteger(body.quota) && (body.quota as number) >= 0))
        return failure(400, 'quota: whole number of bytes or null.');
      await env.DB.prepare('UPDATE accounts SET quota = ? WHERE id = ?').bind(body.quota, id).run();
    }
    const row = await env.DB.prepare('SELECT id, name, quota, blocked FROM accounts WHERE id = ?').bind(id).first();
    return row ? json(row) : failure(404, 'Unknown account.');
  }
  return failure(404, 'Unknown address.');
}

// ----- Essais (wrangler dev seulement) -----

async function testSignIn(url: URL, env: Env): Promise<Response> {
  const n = Number(url.searchParams.get('id'));
  if (!Number.isInteger(n) || n <= 0) return failure(400, 'id expected.');
  const identity = { id: accountId('github', n), name: url.searchParams.get('name') || `test-${n}` };
  const r = await openSession(env, identity, deviceName(url.searchParams.get('device')));
  if ('blocked' in r) return failure(403, r.blocked);
  return json({
    token: r.token,
    account: publicAccount(r.account, identity.id, identity.name),
    device: { id: r.device },
  });
}

// ----- Aiguillage -----

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (path === '/privacy' && req.method === 'GET') return privacyPage('en');
      if (path === '/fr/privacy' && req.method === 'GET') return privacyPage('fr');
      if (path === '/fr' && req.method === 'GET') return homePage('fr');
      // Accueil : page pour un navigateur, état du service sinon (comme /v1/health).
      if (path === '/' && req.method === 'GET' && (req.headers.get('Accept') || '').includes('text/html'))
        return homePage('en');
      if (path === '/' || path === '/v1/health')
        return json({ service: SERVICE, version: VERSION, ok: true, providers: providers(env) });
      if (path === '/v1/auth/login' && req.method === 'GET') return startSignIn(url, env);
      const callback = path.match(/^\/v1\/auth\/callback\/(github|google)$/);
      if (callback && req.method === 'GET') return signInCallback(callback[1] as Provider, url, env, ctx);
      if (path === '/v1/auth/exchange' && req.method === 'POST') return exchangeCode(req, env);
      // TEST n'est défini que dans .dev.vars (wrangler dev), jamais en production.
      if (path === '/v1/test/login' && env.TEST === '1') return testSignIn(url, env);
      if (path.startsWith('/v1/admin/')) return admin(req, path, env);

      const s = await session(req, env);
      if (s instanceof Response) return s;
      if (path === '/v1/account' && req.method === 'GET') return accountInfo(env, s);
      if (path === '/v1/auth/link' && req.method === 'POST') return startLink(req, url, env, s);
      const identity = path.match(/^\/v1\/identities\/([^/]+)$/);
      if (identity && req.method === 'DELETE') {
        const id = decodeURIComponent(identity[1]);
        if (!identityIdValid(id)) return failure(400, 'Invalid identity.');
        return detachIdentity(id, env, s);
      }
      if (path === '/v1/auth/logout' && req.method === 'POST') {
        await env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(s.device).run();
        return json({ ok: true });
      }
      const device = path.match(/^\/v1\/devices\/([A-Za-z0-9_-]+)$/);
      if (device && req.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM devices WHERE id = ? AND account = ?').bind(device[1], s.account).run();
        return accountInfo(env, s);
      }
      if (path === '/v1/items' && req.method === 'GET') return listItems(env, s);
      if (path === '/v1/items' && req.method === 'PUT') return putItem(req, url, env, s);
      if (path === '/v1/items' && req.method === 'DELETE') return deleteItem(url, env, s);
      const b = path.match(/^\/v1\/blobs\/([0-9a-f]{64})$/);
      if (b && req.method === 'GET') return blob(b[1], env, s);
      return failure(404, 'Unknown address.');
    } catch (e) {
      console.error(e);
      return failure(500, 'Sync service error.');
    }
  },

  // Chaque nuit : connexions expirées, contenus qui ne servent plus depuis plus de 30 jours (ou envois interrompus).
  async scheduled(_c: ScheduledController, env: Env): Promise<void> {
    const when = now();
    await env.DB.prepare('DELETE FROM sign_ins WHERE expire < ?').bind(when).run();
    await env.DB.prepare(
      'UPDATE contents SET orphan = ? WHERE orphan IS NULL AND NOT EXISTS (SELECT 1 FROM items i WHERE i.account = contents.account AND i.hash = contents.hash)',
    )
      .bind(when)
      .run();
    const limit = new Date(Date.now() - RETENTION_DAYS * DAY).toISOString();
    for (;;) {
      const batch = await env.DB.prepare('SELECT account, hash FROM contents WHERE orphan < ? LIMIT 500')
        .bind(limit)
        .all<{ account: string; hash: string }>();
      if (!batch.results.length) break;
      await env.DATA.delete(batch.results.map((r) => contentKey(r.account, r.hash)));
      await env.DB.batch(
        batch.results.map((r) =>
          env.DB.prepare('DELETE FROM contents WHERE account = ? AND hash = ?').bind(r.account, r.hash),
        ),
      );
    }
  },
};
