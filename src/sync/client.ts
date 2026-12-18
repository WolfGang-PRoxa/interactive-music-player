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

function serviceUrl(env: NodeJS.ProcessEnv = process.env) {
  const configured = String(env.IMP_SYNC_URL || '').trim();
  return (configured || DEFAULT_URL).replace(/\/+$/, '');
}

/** Une identité (GitHub ou Google) rattachée au compte, telle que le service la décrit. */
export interface SyncIdentity {
  id: string;
  name: string;
  provider: string;
  created?: string;
  seen?: string;
}

/** Le compte tel que le service le présente (`publicAccount` côté Worker). */
export interface SyncAccountSummary {
  id: string;
  name: string;
  provider?: string;
}

/** Réponse de `/v1/account`. */
export interface SyncAccountInfo {
  account: SyncAccountSummary;
  identities: SyncIdentity[];
  device: string;
  quota: number | null;
  used: number;
  devices: Array<{ id: string; name: string; created: string; seen: string }>;
}

/** Réponse de `/v1/auth/exchange` après une connexion. */
export interface SyncExchange {
  token: string;
  account: SyncAccountSummary;
  device: { id: string; name: string };
}

/** Réponse de `/v1/items`. */
export interface SyncItemList {
  version: number;
  items: Array<{ key: string; hash: string; size?: number; version?: number; modified?: string }>;
}

interface SyncErrorDetails {
  status?: number;
  code?: string | null;
  data?: unknown;
}

class SyncError extends Error {
  status: number;
  code: string | null;
  data: unknown;

  constructor(message: string, { status = 0, code = null, data = null }: SyncErrorDetails = {}) {
    super(message);
    this.name = 'SyncError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

interface CallOptions {
  method?: string;
  token?: string | null;
  body?: unknown;
  raw?: string;
  query?: Record<string, string | number>;
}

/**
 * @param route Par exemple `/v1/account`
 */
async function call<T = unknown>(
  route: string,
  { method = 'GET', token = null, body, raw, query }: CallOptions = {},
): Promise<{ data: T; text: string }> {
  const url = new URL(serviceUrl() + route);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: string | undefined;
  if (raw !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    payload = raw;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let response: Response;
  try {
    response = await fetch(url, { method, headers, body: payload, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    const cause = (err as Error).cause as { code?: string } | undefined;
    throw new SyncError(`The account service cannot be reached (${cause?.code || (err as Error).message}).`, {
      code: 'offline',
    });
  }
  const text = await response.text();
  let data: { error?: string; code?: string } | null = null;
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
  return { data: data as T, text };
}

const health = async () => (await call<{ providers?: string[] }>('/v1/health')).data;

/** Adresse de connexion à ouvrir dans le navigateur. */
function signInUrl({
  provider,
  port,
  nonce,
  device,
}: {
  provider: string;
  port: number;
  nonce: string;
  device: string;
}) {
  const url = new URL(serviceUrl() + '/v1/auth/login');
  url.searchParams.set('provider', provider);
  url.searchParams.set('port', String(port));
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('device', device);
  url.searchParams.set('choose', '1');
  return url.toString();
}

const exchange = async (code: string, nonce: string, token: string | null = null) =>
  (await call<SyncExchange>('/v1/auth/exchange', { method: 'POST', token, body: { code, nonce } })).data;
const account = async (token: string) => (await call<SyncAccountInfo>('/v1/account', { token })).data;
const startLink = async (token: string, body: { provider: string; port: number; nonce: string; device: string }) =>
  (await call<{ url: string }>('/v1/auth/link', { method: 'POST', token, body })).data;
const removeIdentity = async (token: string, id: string) =>
  (await call<SyncAccountInfo>(`/v1/identities/${encodeURIComponent(id)}`, { method: 'DELETE', token })).data;
const signOut = async (token: string) => (await call('/v1/auth/logout', { method: 'POST', token })).data;
const listItems = async (token: string) => (await call<SyncItemList>('/v1/items', { token })).data;
const readBlob = async (token: string, hash: string) => (await call(`/v1/blobs/${hash}`, { token })).text;
const putItem = async (token: string, key: string, json: string, hash: string, base: string) =>
  (await call('/v1/items', { method: 'PUT', token, raw: json, query: { key, hash, base: base || '' } })).data;
const deleteItem = async (token: string, key: string, base: string) =>
  (await call('/v1/items', { method: 'DELETE', token, query: { key, base } })).data;

export {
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
