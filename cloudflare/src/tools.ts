// Outils sans dépendance au Worker (testés avec node --test) : clés des éléments, empreintes, état signé de la
// connexion, identité d'un compte Google.

export type Provider = 'github' | 'google';
export const providerValid = (p: unknown): p is Provider => p === 'github' || p === 'google';

/** Identité de connexion : fournisseur et numéro du compte chez lui (qui ne change jamais), « github:123 ». */
export const accountId = (provider: Provider, id: string | number) => `${provider}:${id}`;
export const identityIdValid = (id: unknown): id is string =>
  typeof id === 'string' && /^(github:\d{1,20}|google:[\w.-]{1,255})$/.test(id);

/**
 * Identifiant d'un compte du service : aléatoire (16 caractères) depuis qu'un compte peut avoir plusieurs identités,
 * ou celui de sa première identité pour les comptes créés avant.
 */
export const accountIdValid = (id: unknown): id is string =>
  identityIdValid(id) || (typeof id === 'string' && /^[A-Za-z0-9_-]{16}$/.test(id));

/**
 * Clé d'un élément synchronisé, comme dans IMP (src/sync/items.js) : « playlists » (ordre des playlists), « tracks »
 * (réglages par piste), « playlist:<id> » (une playlist) ou « guild:<id> » (réglages d'écoute d'un serveur Discord).
 */
export const itemKeyValid = (key: unknown): key is string =>
  typeof key === 'string' &&
  (key === 'playlists' || key === 'tracks' || /^playlist:[\w-]{1,120}$/.test(key) || /^guild:\d{1,25}$/.test(key));

export const hashValid = (h: unknown): h is string => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h);

export const hex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const raw = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return hex(await crypto.subtle.digest('SHA-256', raw));
}

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(text: string): Uint8Array {
  const b = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export const random = (n = 32) => base64url(crypto.getRandomValues(new Uint8Array(n)));

/** Comparaison en temps constant. */
export function equal(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}

/** Ce que CV Studio confie au fournisseur pendant la connexion, et que celui-ci rend tel quel au retour. */
export interface State {
  provider: Provider;
  port: number; // port du petit serveur local que CV Studio ouvre le temps de la connexion (127.0.0.1)
  nonce: string; // secret de la demande, connu seulement de ce serveur local
  device: string; // nom du poste
  expire: number; // ms depuis 1970
  link?: string; // « Lier un compte… » : compte du poste déjà connecté auquel rattacher l'identité
}

export async function signState(state: State, secret: string): Promise<string> {
  const body = base64url(new TextEncoder().encode(JSON.stringify(state)));
  return `${body}.${await hmac(secret, body)}`;
}

/** État vérifié (signature et expiration), ou null. */
export async function readState(text: unknown, secret: string, now = Date.now()): Promise<State | null> {
  if (typeof text !== 'string') return null;
  const [body, signature, rest] = text.split('.');
  if (!body || !signature || rest !== undefined) return null;
  if (!equal(signature, await hmac(secret, body))) return null;
  try {
    const state = JSON.parse(new TextDecoder().decode(fromBase64url(body))) as State;
    if (typeof state.expire !== 'number' || state.expire < now) return null;
    if (!providerValid(state.provider) || !portValid(state.port) || !nonceValid(state.nonce)) return null;
    return state;
  } catch {
    return null;
  }
}

export const portValid = (p: unknown): p is number =>
  typeof p === 'number' && Number.isInteger(p) && p >= 1024 && p <= 65535;
export const nonceValid = (n: unknown): n is string => typeof n === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(n);

/** Nom du poste tel qu'affiché dans la liste des appareils (sans caractère de contrôle, 60 caractères au plus). */
export function deviceName(name: unknown): string {
  // eslint-disable-next-line no-control-regex
  const clean = typeof name === 'string' ? name.replace(/[\0-\x1f\x7f]/g, '').trim() : '';
  return (clean || 'PC').slice(0, 60);
}

/**
 * Identité lue dans le jeton d'identité (id_token) que Google renvoie à l'échange du code. Le jeton arrive directement
 * de Google par HTTPS (échange côté serveur) : sa signature n'a pas à être vérifiée (OpenID Connect, § 3.1.3.7), mais
 * l'émetteur, le destinataire et l'expiration le sont. Renvoie null si le jeton ne convient pas.
 */
export function googleIdentity(
  idToken: unknown,
  clientId: string,
  now = Date.now(),
): { id: string; name: string } | null {
  if (typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(parts[1]))) as Record<string, unknown>;
    if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') return null;
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audience.includes(clientId)) return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < now) return null;
    if (typeof claims.sub !== 'string' || !/^[\w.-]{1,255}$/.test(claims.sub)) return null;
    const email = typeof claims.email === 'string' && claims.email_verified !== false ? claims.email : '';
    return { id: claims.sub, name: email || `Google ${claims.sub.slice(-6)}` };
  } catch {
    return null;
  }
}
