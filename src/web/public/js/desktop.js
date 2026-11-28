/**
 * Desktop — Réglages propres à l'application de bureau.
 *
 * L'application ouvre ce tableau de bord dans sa fenêtre et lui prête un pont,
 * `window.impDesktop` (desktop/src/preload/dashboard.ts) : l'état des mises à
 * jour, leurs réglages, la fermeture dans la zone de notification, et
 * l'ancienne copie de la 0.0.7 à supprimer. Sans ce pont — un navigateur, un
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
    renderStatus(state.status);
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
    setTimeout(() => void showPendingNotes(), 1500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else void init();
})();
