/**
 * WebSocket Connection & Network Helper
 */
import { trackNetworkBytes } from './drawer';
import { showToast } from './settingsModal';
import { t } from './state';
import { store } from './store';
import type { ClientMessage, ServerMessage, Timer } from './types';

export let reconnectTimeout: Timer;

const WS_STARTUP_TYPES = new Set(['shutdownBot', 'restartBot', 'clientLog', 'memoryStream']);

/** Envoyés d'eux-mêmes par la page : leur refus n'a rien à dire à personne. */
const WS_SILENT_DURING_STARTUP = new Set(['requestState', 'syncProgress', 'startupFadeinConsumed']);

let wsLastStartupNotice = 0;

function wsNoticeStartupPending() {
  const now = Date.now();
  if (now - wsLastStartupNotice < 2500) return;
  wsLastStartupNotice = now;
  const message = t('toast_bot_starting') || 'Le bot finit de démarrer : cette action sera disponible dans un instant.';
  showToast(message);
}

export function sendWS(payload: ClientMessage) {
  if (store.botStarting && payload && !WS_STARTUP_TYPES.has(payload.type)) {
    if (!WS_SILENT_DURING_STARTUP.has(payload.type)) wsNoticeStartupPending();
    return;
  }
  if (store.socket && store.socket.readyState === WebSocket.OPEN) {
    if (store.currentGuildId && !payload.guildId) {
      payload.guildId = store.currentGuildId;
    }
    store.socket.send(JSON.stringify(payload));
  }
}

export function connectWebSocket(
  onMessageCallback: (message: ServerMessage) => void,
  hooks: { onOpen?: () => void; onClose?: () => void } = {},
) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}`;

  if (store.socket) {
    try {
      store.socket.close();
    } catch (e) {}
  }

  store.socket = new WebSocket(wsUrl);

  store.socket.onopen = function () {
    console.log('[Dashboard] Connected to the WebSocket server.');
    // Le serveur dira tout de suite s'il démarre encore.
    store.botStarting = false;
    const statusDot = document.querySelector<HTMLElement>('.status-dot');
    const statusText = document.querySelector<HTMLElement>('.status-text');
    if (statusDot) statusDot.className = 'status-dot green';
    if (statusText) statusText.textContent = t('status_connected') || 'Connecté';

    sendWS({ type: 'requestState' });
    hooks.onOpen?.();
  };

  store.socket.onmessage = function (event: MessageEvent) {
    try {
      if (event.data && typeof event.data.length === 'number') {
        trackNetworkBytes(event.data.length);
      }
      const data = JSON.parse(event.data);
      onMessageCallback(data);
    } catch (e) {
      console.error('[Dashboard] Error parsing WS message:', e);
    }
  };

  store.socket.onclose = function () {
    console.warn('[Dashboard] WebSocket connection closed. Attempting to reconnect...');
    const statusDot = document.querySelector<HTMLElement>('.status-dot');
    const statusText = document.querySelector<HTMLElement>('.status-text');
    if (statusDot) statusDot.className = 'status-dot red';
    if (statusText) statusText.textContent = t('status_disconnected') || 'Déconnecté';

    clearTimeout(reconnectTimeout);
    reconnectTimeout = setTimeout(() => {
      connectWebSocket(onMessageCallback, hooks);
    }, 3000);
    hooks.onClose?.();
  };

  store.socket.onerror = function (err: Event) {
    console.error('[Dashboard] WebSocket error:', err);
  };
}
