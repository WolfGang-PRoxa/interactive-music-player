/**
 * client — Les appels au service de compte et de synchronisation
 * (`cloudflare/`, https://imp.romainpiau.dev).
 *
 * L'adresse se change par `IMP_SYNC_URL` (essais avec `wrangler dev`). Une
 * erreur garde le statut HTTP et le `code` que le service renvoie (`signin`,
 * `blocked`, `conflict`, `quota`, `size`, `identity-used`, `last-identity`),
 * pour que l'appelant sache quoi faire et que l'interface traduise le message.
 */

const DEFAULT_URL = 'https://imp.romainpiau.dev';
const TIMEOUT_MS = 20_000;

function serviceUrl(env = process.env) {
  const configured = String(env.IMP_SYNC_URL || '').trim();
  return (configured || DEFAULT_URL).replace(/\/+$/, '');
}

class SyncError extends Error {
  constructor(message, { status = 0, code = null, data = null } = {}) {
    super(message);
    this.name = 'SyncError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

/**
 * @param {string} route Par exemple `/v1/account`
 * @param {{ method?: string, token?: string|null, body?: unknown, raw?: string, query?: object }} [options]
 */
async function call(route, { method = 'GET', token = null, body, raw, query } = {}) {
  const url = new URL(serviceUrl() + route);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    payload = raw;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(url, { method, headers, body: payload, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new SyncError(`The account service cannot be reached (${err.cause?.code || err.message}).`, {
      code: 'offline',
    });
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {}
  if (!response.ok) {
    throw new SyncError((data && data.error) || `The account service answered ${response.status}.`, {
      status: response.status,
      code: (data && data.code) || null,
      data,
    });
  }
  return { data, text };
}

const health = async () => (await call('/v1/health')).data;

/** Adresse de connexion à ouvrir dans le navigateur. */
function signInUrl({ provider, port, nonce, device }) {
  const url = new URL(serviceUrl() + '/v1/auth/login');
  url.searchParams.set('provider', provider);
  url.searchParams.set('port', String(port));
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('device', device);
  url.searchParams.set('choose', '1');
  return url.toString();
}

const exchange = async (code, nonce, token = null) =>
  (await call('/v1/auth/exchange', { method: 'POST', token, body: { code, nonce } })).data;
const account = async (token) => (await call('/v1/account', { token })).data;
const startLink = async (token, body) => (await call('/v1/auth/link', { method: 'POST', token, body })).data;
const removeIdentity = async (token, id) =>
  (await call(`/v1/identities/${encodeURIComponent(id)}`, { method: 'DELETE', token })).data;
const signOut = async (token) => (await call('/v1/auth/logout', { method: 'POST', token })).data;
const listItems = async (token) => (await call('/v1/items', { token })).data;
const readBlob = async (token, hash) => (await call(`/v1/blobs/${hash}`, { token })).text;
const putItem = async (token, key, json, hash, base) =>
  (await call('/v1/items', { method: 'PUT', token, raw: json, query: { key, hash, base: base || '' } })).data;
const deleteItem = async (token, key, base) =>
  (await call('/v1/items', { method: 'DELETE', token, query: { key, base } })).data;

module.exports = {
  SyncError,
  serviceUrl,
  health,
  signInUrl,
  exchange,
  account,
  startLink,
  removeIdentity,
  signOut,
  listItems,
  readBlob,
  putItem,
  deleteItem,
};
