/**
 * Desktop — Réglages propres à l'application de bureau.
 *
 * L'application ouvre ce tableau de bord dans sa fenêtre et lui prête un pont,
 * `window.impDesktop` (desktop/src/preload/dashboard.ts) : l'état des mises à
 * jour, leurs réglages, la fermeture dans la zone de notification,
 * l'ancienne copie de la 0.0.7 à supprimer, les raccourcis du Bureau et du
 * menu Démarrer, et les dossiers des données et des fichiers (ouvrir,
 * déplacer). Sans ce pont — un navigateur, un
 * téléphone, un clone lancé à la main —, rien de tout cela ne s'affiche : la
 * page ne montre que la version.
 *
 * L'application elle-même tient les réglages (`desktop.json`) et fait le
 * travail ; cette page ne fait que les montrer et transmettre les clics.
 *
 * Après une mise à jour, l'application garde la version dont les nouveautés
 * restent à montrer : la page ouvre alors une fois le journal des
 * modifications (changelog.ts), qui les donne à lire.
 */
import { byId } from './dom';
import { openChangelogModal } from './changelog';
import { CustomSelect } from './customSelect';
import { showToast } from './settingsModal';
import { t as translate } from './state';
import type {
  ChoiceResult,
  DesktopFolders,
  DesktopShortcuts,
  ShortcutPlace,
  DesktopState,
  UpdateSettings,
  UpdateStatus,
} from './desktopBridge';

/** Absent d'un navigateur : `start` s'arrête alors là, et rien d'ici ne sert. */
const bridge = window.impDesktop!;

function t(key: string, fallback: string, vars?: Record<string, string | number>) {
  const translated = translate(key);
  let text = translated && translated !== key ? translated : fallback;
  for (const [name, value] of Object.entries(vars || {})) text = text.replace(`{${name}}`, String(value));
  return text;
}

function toast(message: string) {
  showToast(message);
}

let state: DesktopState | null = null;

/** Une heure courte, dans la langue du système. */
function clock(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '';
  }
}

function statusText(status: UpdateStatus) {
  switch (status.state) {
    case 'unavailable':
      return t('desktop_status_unavailable', 'Seule l’application installée se met à jour.');
    case 'checking':
      return t('desktop_status_checking', 'Recherche en cours…');
    case 'up-to-date':
      return status.checkedAt
        ? t('desktop_status_up_to_date_at', 'À jour (vérifié à {time}).', { time: clock(status.checkedAt) })
        : t('desktop_status_up_to_date', 'À jour.');
    case 'available':
      return t('desktop_status_available', 'Version {version} disponible.', { version: status.version || '' });
    case 'downloading':
      return t('desktop_status_downloading', 'Téléchargement de la {version} : {percent} %', {
        version: status.version || '',
        percent: status.percent || 0,
      });
    case 'downloaded':
      return t('desktop_status_downloaded', 'Version {version} prête à installer.', {
        version: status.version || '',
      });
    case 'error':
      return t('desktop_status_error', 'Vérification impossible : {message}', { message: status.message || '' });
    default:
      return t('desktop_status_idle', 'Version {version} installée.', { version: state ? state.version : '' });
  }
}

function renderStatus(status: UpdateStatus) {
  byId('desktop-update-status').textContent = statusText(status);
  const busy = status.state === 'checking' || status.state === 'downloading';
  byId<HTMLButtonElement>('btn-desktop-check').disabled =
    busy || status.state === 'downloaded' || status.state === 'unavailable';
  byId<HTMLButtonElement>('btn-desktop-download').classList.toggle('hidden', status.state !== 'available');
  byId<HTMLButtonElement>('btn-desktop-install').disabled = status.state !== 'downloaded';
}

function render(next: DesktopState | null) {
  if (!next) return;
  state = next;
  byId('desktop-updates').classList.remove('hidden');
  const u = state.updates;
  byId<HTMLInputElement>('desktop-auto-check').checked = u.autoCheck;
  byId<HTMLSelectElement>('desktop-interval-select').value = String(u.intervalHours);
  byId<HTMLSelectElement>('desktop-interval-select').disabled = !u.autoCheck;
  byId<HTMLInputElement>('desktop-auto-download').checked = u.autoDownload;
  byId<HTMLInputElement>('desktop-install-on-quit').checked = u.installOnQuit;
  byId<HTMLInputElement>('desktop-show-notes').checked = u.showNotes;
  byId<HTMLInputElement>('desktop-close-to-tray').checked = state.closeToTray;
  byId('desktop-legacy-row').classList.toggle('hidden', !state.legacyCopy);
  renderFolders(state.folders);
  renderStatus(state.status);
}

/** Les dossiers : chemins, et déplacement en attente du dossier des fichiers. */
function renderFolders(folders: DesktopFolders) {
  if (!folders) return;
  byId('desktop-data-path').textContent = folders.data || '';
  const files = byId('desktop-files-row');
  files.classList.toggle('hidden', !folders.files);
  if (!folders.files) return;
  byId('desktop-files-path').textContent = folders.files;
  const pending = folders.pending;
  const note = byId('desktop-files-pending');
  note.classList.toggle('hidden', !pending);
  note.textContent = pending
    ? t('desktop_files_pending', 'Sera déplacé vers {path} au prochain démarrage du bot.', { path: pending })
    : '';
  byId<HTMLButtonElement>('btn-desktop-move-files').classList.toggle('hidden', !folders.movable || Boolean(pending));
  byId<HTMLButtonElement>('btn-desktop-default-files').classList.toggle(
    'hidden',
    !folders.movable || folders.isDefault || Boolean(pending),
  );
  byId<HTMLButtonElement>('btn-desktop-restart-files').classList.toggle('hidden', !pending);
  byId<HTMLButtonElement>('btn-desktop-cancel-files').classList.toggle('hidden', !pending);
}

/* -- Raccourcis (Bureau, menu Démarrer) -------------------------------- */

const SHORTCUT_PLACES: ShortcutPlace[] = ['desktop', 'menu'];

/** Ce que dit l'état d'un raccourci quand il ne va pas de soi. */
const SHORTCUT_HINTS: Record<string, [string, string]> = {
  'other-name': ['desktop_shortcut_other_name', 'Un raccourci sous un autre nom ouvre déjà l’application.'],
  outdated: ['desktop_shortcut_outdated', 'Le raccourci ouvre une ancienne copie : activez pour le réparer.'],
  broken: ['desktop_shortcut_broken', 'Le raccourci ne mène plus nulle part : activez pour le réparer.'],
  foreign: ['desktop_shortcut_foreign', 'Un autre programme porte déjà ce nom : il est laissé en place.'],
};

const SHORTCUT_OUTCOMES: Record<string, [string, string]> = {
  refused: ['desktop_shortcut_refused', 'Raccourci laissé en place : il n’ouvre pas cette application.'],
  failed: ['desktop_shortcut_failed', 'Raccourci impossible à modifier. Les détails sont dans le journal.'],
};

function renderShortcuts(shortcuts: DesktopShortcuts | null) {
  const supported = Boolean(shortcuts && shortcuts.supported);
  for (const id of SHORTCUT_PLACES) {
    const place = supported ? shortcuts!.places.find((p) => p.id === id) : null;
    byId(`desktop-shortcut-${id}-row`).classList.toggle('hidden', !place);
    if (!place) continue;
    byId<HTMLInputElement>(`desktop-shortcut-${id}`).checked = place.present;
    const hint = byId(`desktop-shortcut-${id}-hint`);
    const text = SHORTCUT_HINTS[place.status];
    hint.classList.toggle('hidden', !text);
    hint.textContent = text ? t(text[0], text[1]) : '';
  }
  // Sous Linux, c'est le menu des applications.
  if (supported && shortcuts!.platform === 'linux') {
    const label = document.querySelector<HTMLElement>('[data-i18n="desktop_shortcut_menu"]');
    if (label) {
      label.dataset.i18n = 'desktop_shortcut_menu_linux';
      label.textContent = t('desktop_shortcut_menu_linux', 'Raccourci dans le menu des applications');
    }
  }
}

async function refreshShortcuts() {
  try {
    renderShortcuts(await bridge.getShortcuts());
  } catch (e) {
    renderShortcuts(null);
  }
}

async function setShortcut(id: ShortcutPlace, enabled: boolean) {
  try {
    const result = await bridge.setShortcut(id, enabled);
    if (!result) return;
    renderShortcuts(result.state);
    const message = SHORTCUT_OUTCOMES[result.outcome];
    if (message) toast(t(message[0], message[1]));
  } catch (e) {
    toast(t(SHORTCUT_OUTCOMES.failed[0], SHORTCUT_OUTCOMES.failed[1]));
    void refreshShortcuts();
  }
}

const MOVE_ERRORS: Record<string, [string, string]> = {
  same: ['desktop_move_err_same', "C'est déjà le dossier des fichiers."],
  inside: ['desktop_move_err_inside', "Choisissez un dossier qui n'est pas à l'intérieur du dossier actuel."],
  not_empty: [
    'desktop_move_err_not_empty',
    'Ce dossier contient déjà des imports, des téléchargements ou un cache : choisissez-en un autre.',
  ],
  unwritable: ['desktop_move_err_unwritable', "Ce dossier n'accepte pas l'écriture."],
  unavailable: [
    'desktop_move_err_unavailable',
    "Le dossier des fichiers ne se déplace que dans l'application installée.",
  ],
};

/** Réponse d'un choix de dossier : un état, et peut-être un refus à dire. */
function afterChoice(result: ChoiceResult | null) {
  if (!result) return;
  render(result.state);
  const error = result.error && MOVE_ERRORS[result.error];
  if (error) toast(t(error[0], error[1]));
}

async function setUpdates(partial: Partial<UpdateSettings>) {
  try {
    render(await bridge.setUpdates(partial));
  } catch (e) {
    toast(t('desktop_save_failed', 'Réglage non enregistré.'));
  }
}

function bind() {
  byId<HTMLButtonElement>('btn-desktop-check').addEventListener('click', () => void bridge.checkNow());
  byId<HTMLButtonElement>('btn-desktop-download').addEventListener('click', () => void bridge.download());
  byId<HTMLButtonElement>('btn-desktop-install').addEventListener('click', () => void bridge.install());

  byId<HTMLInputElement>('desktop-auto-check').addEventListener('change', (e) =>
    setUpdates({ autoCheck: (e.target as HTMLInputElement).checked }),
  );
  byId<HTMLSelectElement>('desktop-interval-select').addEventListener('change', (e) =>
    setUpdates({ intervalHours: Number((e.target as HTMLInputElement).value) }),
  );
  byId<HTMLInputElement>('desktop-auto-download').addEventListener('change', (e) =>
    setUpdates({ autoDownload: (e.target as HTMLInputElement).checked }),
  );
  byId<HTMLInputElement>('desktop-install-on-quit').addEventListener('change', (e) =>
    setUpdates({ installOnQuit: (e.target as HTMLInputElement).checked }),
  );
  byId<HTMLInputElement>('desktop-show-notes').addEventListener('change', (e) =>
    setUpdates({ showNotes: (e.target as HTMLInputElement).checked }),
  );
  byId<HTMLInputElement>('desktop-close-to-tray').addEventListener('change', async (e) => {
    render(await bridge.setCloseToTray((e.target as HTMLInputElement).checked));
  });

  for (const id of SHORTCUT_PLACES) {
    byId(`desktop-shortcut-${id}`).addEventListener(
      'change',
      (e) => void setShortcut(id, (e.target as HTMLInputElement).checked),
    );
  }
  // Un raccourci supprimé ou ajouté à la main : relu au retour dans la fenêtre.
  window.addEventListener('focus', () => void refreshShortcuts());

  byId<HTMLButtonElement>('btn-desktop-open-data').addEventListener('click', () => void bridge.openFolder('data'));
  byId<HTMLButtonElement>('btn-desktop-open-files').addEventListener('click', () => void bridge.openFolder('files'));
  byId<HTMLButtonElement>('btn-desktop-move-files').addEventListener('click', async () =>
    afterChoice(await bridge.chooseFilesFolder()),
  );
  byId<HTMLButtonElement>('btn-desktop-default-files').addEventListener('click', async () =>
    afterChoice(await bridge.defaultFilesFolder()),
  );
  byId<HTMLButtonElement>('btn-desktop-cancel-files').addEventListener('click', async () =>
    render(await bridge.cancelFilesMove()),
  );
  byId<HTMLButtonElement>('btn-desktop-restart-files').addEventListener('click', () => void bridge.restartBot());

  byId<HTMLButtonElement>('btn-desktop-legacy').addEventListener('click', async () => {
    try {
      render(await bridge.removeLegacyCopy());
      toast(t('desktop_legacy_removed', 'Ancienne copie supprimée.'));
    } catch (e) {
      toast(t('desktop_legacy_failed', 'Suppression impossible : un fichier est peut-être ouvert.'));
    }
  });

  bridge.onUpdateStatus((status) => {
    if (state) state.status = status;
    renderStatus(status);
  });

  const select = byId<HTMLSelectElement>('desktop-interval-select');
  if (!select.dataset.customSelectInit) {
    select.dataset.customSelectInit = 'true';
    try {
      new CustomSelect(select);
    } catch (e) {
      // la liste native reste utilisable
    }
  }
}

/** Nouveautés d'une mise à jour : le journal s'ouvre une fois, une fois la page prête. */
async function showPendingNotes() {
  const pending = await bridge.takePendingNotes();
  if (pending) {
    toast(t('desktop_updated', 'Mise à jour en {version} : voici les nouveautés.', { version: pending }));
    void openChangelogModal();
  }
}

async function init() {
  bind();
  try {
    render(await bridge.getState());
  } catch (e) {
    // Pont présent mais muet : la page reste celle d'un navigateur.
    return;
  }
  void refreshShortcuts();
  setTimeout(() => void showPendingNotes(), 1500);
}

/** Branche le module sur la page ; appelé par boot.ts, dans l'ordre de la page. */
export function start(): void {
  if (!bridge) return;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else void init();
}
