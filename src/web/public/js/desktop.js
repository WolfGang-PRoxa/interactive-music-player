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
 * modifications (js/changelog.js), qui les donne à lire.
 */

window.MusicPlayer = window.MusicPlayer || {};

(function () {
  'use strict';

  const bridge = window.impDesktop;
  if (!bridge) return;

  function t(key, fallback, vars) {
    const translated = typeof window.MusicPlayer.t === 'function' ? window.MusicPlayer.t(key) : key;
    let text = translated && translated !== key ? translated : fallback;
    for (const [name, value] of Object.entries(vars || {})) text = text.replace(`{${name}}`, String(value));
    return text;
  }

  function toast(message) {
    if (typeof window.MusicPlayer.showToast === 'function') window.MusicPlayer.showToast(message);
  }

  const $ = (id) => document.getElementById(id);

  let state = null;

  /** Une heure courte, dans la langue du système. */
  function clock(iso) {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function statusText(status) {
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

  function renderStatus(status) {
    $('desktop-update-status').textContent = statusText(status);
    const busy = status.state === 'checking' || status.state === 'downloading';
    $('btn-desktop-check').disabled = busy || status.state === 'downloaded' || status.state === 'unavailable';
    $('btn-desktop-download').classList.toggle('hidden', status.state !== 'available');
    $('btn-desktop-install').disabled = status.state !== 'downloaded';
  }

  function render(next) {
    if (!next) return;
    state = next;
    $('desktop-updates').classList.remove('hidden');
    const u = state.updates;
    $('desktop-auto-check').checked = u.autoCheck;
    $('desktop-interval-select').value = String(u.intervalHours);
    $('desktop-interval-select').disabled = !u.autoCheck;
    $('desktop-auto-download').checked = u.autoDownload;
    $('desktop-install-on-quit').checked = u.installOnQuit;
    $('desktop-show-notes').checked = u.showNotes;
    $('desktop-close-to-tray').checked = state.closeToTray;
    $('desktop-legacy-row').classList.toggle('hidden', !state.legacyCopy);
    renderFolders(state.folders);
    renderStatus(state.status);
  }

  /** Les dossiers : chemins, et déplacement en attente du dossier des fichiers. */
  function renderFolders(folders) {
    if (!folders) return;
    $('desktop-data-path').textContent = folders.data || '';
    const files = $('desktop-files-row');
    files.classList.toggle('hidden', !folders.files);
    if (!folders.files) return;
    $('desktop-files-path').textContent = folders.files;
    const pending = folders.pending;
    const note = $('desktop-files-pending');
    note.classList.toggle('hidden', !pending);
    note.textContent = pending
      ? t('desktop_files_pending', 'Sera déplacé vers {path} au prochain démarrage du bot.', { path: pending })
      : '';
    $('btn-desktop-move-files').classList.toggle('hidden', !folders.movable || Boolean(pending));
    $('btn-desktop-default-files').classList.toggle(
      'hidden',
      !folders.movable || folders.isDefault || Boolean(pending),
    );
    $('btn-desktop-restart-files').classList.toggle('hidden', !pending);
    $('btn-desktop-cancel-files').classList.toggle('hidden', !pending);
  }

  /* -- Raccourcis (Bureau, menu Démarrer) -------------------------------- */

  const SHORTCUT_PLACES = ['desktop', 'menu'];

  /** Ce que dit l'état d'un raccourci quand il ne va pas de soi. */
  const SHORTCUT_HINTS = {
    'other-name': ['desktop_shortcut_other_name', 'Un raccourci sous un autre nom ouvre déjà l’application.'],
    outdated: ['desktop_shortcut_outdated', 'Le raccourci ouvre une ancienne copie : activez pour le réparer.'],
    broken: ['desktop_shortcut_broken', 'Le raccourci ne mène plus nulle part : activez pour le réparer.'],
    foreign: ['desktop_shortcut_foreign', 'Un autre programme porte déjà ce nom : il est laissé en place.'],
  };

  const SHORTCUT_OUTCOMES = {
    refused: ['desktop_shortcut_refused', 'Raccourci laissé en place : il n’ouvre pas cette application.'],
    failed: ['desktop_shortcut_failed', 'Raccourci impossible à modifier. Les détails sont dans le journal.'],
  };

  function renderShortcuts(shortcuts) {
    const supported = Boolean(shortcuts && shortcuts.supported);
    for (const id of SHORTCUT_PLACES) {
      const place = supported ? shortcuts.places.find((p) => p.id === id) : null;
      $(`desktop-shortcut-${id}-row`).classList.toggle('hidden', !place);
      if (!place) continue;
      $(`desktop-shortcut-${id}`).checked = place.present;
      const hint = $(`desktop-shortcut-${id}-hint`);
      const text = SHORTCUT_HINTS[place.status];
      hint.classList.toggle('hidden', !text);
      hint.textContent = text ? t(text[0], text[1]) : '';
    }
    // Sous Linux, c'est le menu des applications.
    if (supported && shortcuts.platform === 'linux') {
      const label = document.querySelector('[data-i18n="desktop_shortcut_menu"]');
      if (label) {
        label.dataset.i18n = 'desktop_shortcut_menu_linux';
        label.textContent = t('desktop_shortcut_menu_linux', 'Raccourci dans le menu des applications');
      }
    }
  }

  async function refreshShortcuts() {
    if (typeof bridge.getShortcuts !== 'function') return;
    try {
      renderShortcuts(await bridge.getShortcuts());
    } catch (e) {
      renderShortcuts(null);
    }
  }

  async function setShortcut(id, enabled) {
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

  const MOVE_ERRORS = {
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
  function afterChoice(result) {
    if (!result) return;
    render(result.state);
    const error = result.error && MOVE_ERRORS[result.error];
    if (error) toast(t(error[0], error[1]));
  }

  async function setUpdates(partial) {
    try {
      render(await bridge.setUpdates(partial));
    } catch (e) {
      toast(t('desktop_save_failed', 'Réglage non enregistré.'));
    }
  }

  function bind() {
    $('btn-desktop-check').addEventListener('click', () => void bridge.checkNow());
    $('btn-desktop-download').addEventListener('click', () => void bridge.download());
    $('btn-desktop-install').addEventListener('click', () => void bridge.install());

    $('desktop-auto-check').addEventListener('change', (e) => setUpdates({ autoCheck: e.target.checked }));
    $('desktop-interval-select').addEventListener('change', (e) =>
      setUpdates({ intervalHours: Number(e.target.value) }),
    );
    $('desktop-auto-download').addEventListener('change', (e) => setUpdates({ autoDownload: e.target.checked }));
    $('desktop-install-on-quit').addEventListener('change', (e) => setUpdates({ installOnQuit: e.target.checked }));
    $('desktop-show-notes').addEventListener('change', (e) => setUpdates({ showNotes: e.target.checked }));
    $('desktop-close-to-tray').addEventListener('change', async (e) => {
      render(await bridge.setCloseToTray(e.target.checked));
    });

    for (const id of SHORTCUT_PLACES) {
      $(`desktop-shortcut-${id}`).addEventListener('change', (e) => void setShortcut(id, e.target.checked));
    }
    // Un raccourci supprimé ou ajouté à la main : relu au retour dans la fenêtre.
    window.addEventListener('focus', () => void refreshShortcuts());

    $('btn-desktop-open-data').addEventListener('click', () => void bridge.openFolder('data'));
    $('btn-desktop-open-files').addEventListener('click', () => void bridge.openFolder('files'));
    $('btn-desktop-move-files').addEventListener('click', async () => afterChoice(await bridge.chooseFilesFolder()));
    $('btn-desktop-default-files').addEventListener('click', async () =>
      afterChoice(await bridge.defaultFilesFolder()),
    );
    $('btn-desktop-cancel-files').addEventListener('click', async () => render(await bridge.cancelFilesMove()));
    $('btn-desktop-restart-files').addEventListener('click', () => void bridge.restartBot());

    $('btn-desktop-legacy').addEventListener('click', async () => {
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

    const select = $('desktop-interval-select');
    const CustomSelectClass =
      window.CustomSelect ||
      window.MusicPlayer.CustomSelect ||
      (typeof CustomSelect === 'function' ? CustomSelect : null);
    if (typeof CustomSelectClass === 'function' && !select.dataset.customSelectInit) {
      select.dataset.customSelectInit = 'true';
      try {
        new CustomSelectClass(select);
      } catch (e) {
        // la liste native reste utilisable
      }
    }
  }

  /** Nouveautés d'une mise à jour : le journal s'ouvre une fois, une fois la page prête. */
  async function showPendingNotes() {
    const pending = await bridge.takePendingNotes();
    if (pending && typeof window.MusicPlayer.openChangelogModal === 'function') {
      toast(t('desktop_updated', 'Mise à jour en {version} : voici les nouveautés.', { version: pending }));
      void window.MusicPlayer.openChangelogModal();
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else void init();
})();
