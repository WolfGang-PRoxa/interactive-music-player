/**
 * syncAccount — Le compte GitHub ou Google de l'installation (sections
 * « Compte et synchronisation » et « Soutien » des paramètres), et le bouton
 * « Buy Me a Coffee » de l'en-tête.
 *
 * Le compte est celui du bot, pas du visiteur : seul le maître le voit (le
 * serveur refuse de toute façon `/api/sync` aux invités). La connexion s'ouvre
 * dans le navigateur du système, puis revient sur le bot ; la section se
 * redemande l'état toutes les deux secondes jusqu'à ce retour.
 *
 * Le bouton de don se cache seulement dans la vue du maître, et seulement si
 * le service a reconnu le propriétaire des applications (identité GitHub
 * 194086681) : voir src/utils/support.ts.
 */
import { byId } from './dom';
import { t as translate } from './state';
import type { Timer } from './types';

interface SyncIdentity {
  id: string;
  provider: string;
  name: string;
}

/** Réponse de `/api/sync` : le compte de l'installation, sans sa clé. */
interface AccountView {
  signedIn: boolean;
  identities?: SyncIdentity[];
  account?: { name: string } | null;
  used?: number | null;
  quota?: number | null;
  lastSync?: string | null;
  syncing?: boolean;
  /** Code de la dernière erreur, ou l'erreur elle-même. */
  error?: unknown;
}

/** Réponse de `/api/support`. */
interface SupportView {
  hidden: boolean;
  canHide: boolean;
}

const section = byId('sync-section');
const supportSection = byId('support-section');
const coffee = byId<HTMLAnchorElement>('btn-buy-coffee');

const FALLBACK: Record<string, string> = {
  sync_signed_in_as: 'Connected as {name}',
  sync_last: 'Last sync: {time}',
  sync_never: 'Not synced yet',
  sync_running: 'Syncing…',
  sync_space: '{used} of {quota} used',
  sync_waiting: 'Finish signing in in your browser…',
  sync_remove: 'Remove',
  sync_this_pc: 'this PC',
  sync_error_offline: 'The account service cannot be reached. Sync will resume when it answers.',
  sync_error_quota: 'The sync space of this account is full.',
  sync_error_blocked: 'This account can no longer use sync.',
  sync_error_identity_used: 'This account already leads to another account that holds data.',
  sync_error_last_identity: 'This is the only way to sign in to this account: it cannot be removed.',
  sync_error_unavailable: 'Signing in is not available yet.',
  sync_error_generic: 'Sync failed: {message}',
};

function t(key: string, vars?: Record<string, string | number>) {
  const value = translate(key);
  let text = value && value !== key ? value : FALLBACK[key] || key;
  for (const [name, v] of Object.entries(vars || {})) text = text.replace(`{${name}}`, String(v));
  return text;
}

const isMaster = () => {
  const role = document.documentElement.dataset.role;
  return !role || role === 'master';
};

async function api(path: string, options: RequestInit = {}) {
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(new Error(data.error || String(response.status)), data, { status: response.status });
  return data;
}

function errorText(failure: unknown) {
  if (!failure) return '';
  const error = failure as { code?: string; status?: number; message?: string; error?: string };
  const known: Record<string, string> = {
    offline: 'sync_error_offline',
    quota: 'sync_error_quota',
    blocked: 'sync_error_blocked',
    'identity-used': 'sync_error_identity_used',
    'last-identity': 'sync_error_last_identity',
  };
  if (error.code && known[error.code]) return t(known[error.code]);
  if (error.status === 503) return t('sync_error_unavailable');
  return t('sync_error_generic', { message: error.message || error.error || '' });
}

const message = byId('sync-message');
function say(text: string) {
  if (!message) return;
  message.textContent = text || '';
  message.classList.toggle('hidden', !text);
}

function size(bytes: number) {
  if (typeof bytes !== 'number') return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function when(iso: string) {
  try {
    return new Date(iso).toLocaleString(document.documentElement.lang || undefined, {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  } catch (e) {
    return iso;
  }
}

const PROVIDER_NAMES: Record<string, string> = { github: 'GitHub', google: 'Google' };
let status: AccountView | null = null;
let waiting: Timer;

function render(next: AccountView | null) {
  status = next;
  const signedIn = Boolean(status && status.signedIn);
  byId('sync-signed-out').classList.toggle('hidden', signedIn);
  byId('sync-signed-in').classList.toggle('hidden', !signedIn);
  if (!status || !signedIn) {
    say(waiting ? t('sync_waiting') : errorText(status && status.error));
    return;
  }

  const list = byId('sync-identities');
  list.replaceChildren();
  const identities = status.identities && status.identities.length ? status.identities : [];
  for (const identity of identities) {
    const item = document.createElement('li');
    item.className = 'sync-identity';
    const badge = document.createElement('span');
    badge.className = `sync-provider-badge sync-provider-${identity.provider}`;
    badge.textContent = PROVIDER_NAMES[identity.provider] || identity.provider;
    const name = document.createElement('span');
    name.className = 'sync-identity-name';
    name.textContent = identity.name;
    item.append(badge, name);
    if (identities.length > 1) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'maint-btn secondary sync-remove';
      remove.textContent = t('sync_remove');
      remove.addEventListener('click', () => removeIdentity(identity.id));
      item.append(remove);
    }
    list.append(item);
  }
  if (!identities.length && status.account) {
    const item = document.createElement('li');
    item.className = 'sync-identity';
    item.textContent = t('sync_signed_in_as', { name: status.account.name });
    list.append(item);
  }
  const has = (p: string) => identities.some((i) => i.provider === p);
  byId<HTMLButtonElement>('sync-link-github').classList.toggle('hidden', identities.length === 0 || has('github'));
  byId<HTMLButtonElement>('sync-link-google').classList.toggle('hidden', identities.length === 0 || has('google'));

  const parts = [];
  parts.push(
    status.syncing
      ? t('sync_running')
      : status.lastSync
        ? t('sync_last', { time: when(status.lastSync) })
        : t('sync_never'),
  );
  if (typeof status.used === 'number' && typeof status.quota === 'number')
    parts.push(t('sync_space', { used: size(status.used), quota: size(status.quota) }));
  byId('sync-status-text').textContent = parts.join(' · ');
  say(waiting ? t('sync_waiting') : errorText(status.error));
}

async function refresh(force = false) {
  if (!isMaster()) {
    section.classList.add('hidden');
    return;
  }
  try {
    render(await api(`/sync${force ? '?refresh=1' : ''}`));
    section.classList.remove('hidden');
  } catch (err) {
    section.classList.add('hidden');
  }
  refreshSupport();
}

/** Attend le retour du navigateur : l'état change (connexion ou identité ajoutée), ou 5 minutes passent. */
function waitForReturn(before: AccountView) {
  clearInterval(waiting);
  const started = Date.now();
  waiting = setInterval(async () => {
    let next: AccountView | null = null;
    try {
      next = await api('/sync?refresh=1');
    } catch (e) {}
    const changed =
      next &&
      (next.signedIn !== before.signedIn || (next.identities || []).length !== (before.identities || []).length);
    if (changed || Date.now() - started > 5 * 60_000) {
      clearInterval(waiting);
      waiting = undefined;
    }
    if (next) render(next);
    if (changed) refreshSupport();
  }, 2000);
  say(t('sync_waiting'));
}

/** Dans l'application de bureau, window.open part dans le navigateur du système (desktop/src/main/index.ts). */
function openOutside(url: string) {
  const opened = window.open(url, '_blank');
  if (opened) opened.opener = null;
  else if (!window.impDesktop) window.location.href = url;
}

async function begin(kind: string, provider: string) {
  const before = status || { signedIn: false, identities: [] };
  try {
    const { url } = await api(`/sync/${kind}`, { method: 'POST', body: JSON.stringify({ provider }) });
    openOutside(url);
    waitForReturn(before);
  } catch (err) {
    say(errorText(err));
  }
}

async function removeIdentity(id: string) {
  try {
    render(await api(`/sync/identities/${encodeURIComponent(id)}`, { method: 'DELETE' }));
    refreshSupport();
  } catch (err) {
    say(errorText(err));
  }
}

/* ── Le bouton de don ── */

const hideBox = byId<HTMLInputElement>('support-hide');

function applySupport(view: SupportView | null) {
  const hidden = Boolean(view && view.hidden);
  if (coffee) coffee.classList.toggle('support-hidden', hidden);
  if (supportSection) supportSection.classList.toggle('hidden', !(view && view.canHide));
  if (hideBox) hideBox.checked = hidden;
}

async function refreshSupport() {
  try {
    applySupport(await api('/support'));
  } catch (e) {
    applySupport(null);
  }
}

// À l'ouverture des paramètres, et une fois au chargement pour le bouton de l'en-tête.
const modal = byId('settings-modal');

/** Branche le module sur la page ; appelé par boot.ts, dans l'ordre de la page. */
export function start(): void {
  if (!section) return;

  section.querySelectorAll<HTMLElement>('[data-sync-signin]').forEach((button) => {
    button.addEventListener('click', () => begin('signin', button.dataset.syncSignin!));
  });
  byId<HTMLButtonElement>('sync-link-github').addEventListener('click', () => begin('link', 'github'));
  byId<HTMLButtonElement>('sync-link-google').addEventListener('click', () => begin('link', 'google'));
  byId<HTMLButtonElement>('sync-now').addEventListener('click', async () => {
    render({ ...status!, syncing: true });
    try {
      render(await api('/sync/now', { method: 'POST' }));
    } catch (err) {
      say(errorText(err));
    }
  });
  byId<HTMLButtonElement>('sync-signout').addEventListener('click', async () => {
    try {
      render(await api('/sync/signout', { method: 'POST' }));
      refreshSupport();
    } catch (err) {
      say(errorText(err));
    }
  });

  if (hideBox) {
    hideBox.addEventListener('change', async () => {
      try {
        applySupport(await api('/support', { method: 'PUT', body: JSON.stringify({ hidden: hideBox.checked }) }));
      } catch (err) {
        hideBox.checked = !hideBox.checked;
        say(errorText(err));
      }
    });
  }
  if (modal) {
    new MutationObserver(() => {
      if (!modal.classList.contains('hidden')) refresh();
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
  }
  refresh();
}

export { refresh as refreshSyncAccount };
