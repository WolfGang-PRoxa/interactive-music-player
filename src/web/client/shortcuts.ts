/**
 * Shortcuts — les raccourcis communs aux applications de bureau.
 *
 * `Ctrl` + `,` ouvre et ferme les paramètres, `F1` la documentation, et
 * `Ctrl` + `F` mène au champ de recherche. `Ctrl` + `W` et le zoom sont à la
 * fenêtre de l'application (desktop/src/main/index.ts) : une page ne peut ni se
 * fermer, ni régler son propre zoom.
 *
 * `Ctrl` + `F` n'est pris que dans l'application. Dans un navigateur, la touche
 * a déjà un sens, la recherche dans la page, que rien ici ne remplacerait.
 *
 * Rien ne passe derrière une fenêtre qui attend une réponse : la connexion, une
 * confirmation, un redémarrage. La liste montrée dans les paramètres est dans
 * index.html (`#shortcuts-section`).
 */
import { byId } from './dom';
import { closeChangelogModal } from './changelog';
import { closeDocsModal, openDocsModal } from './docs';

const isOpen = (id: string) => !!byId(id) && !byId(id).classList.contains('hidden');
const inApp = () => !!window.impDesktop;

/** Une fenêtre qui attend une réponse, autre que les paramètres. */
function isBusy() {
  if (document.body.classList.contains('login-gate-open')) return true;
  return !!document.querySelector(
    '.maintenance-overlay:not(.hidden):not(#settings-modal), .restart-overlay:not(.hidden)',
  );
}

/** Ferme les deux lecteurs, qui s'ouvrent par-dessus les paramètres. */
function closeReaders() {
  const docs = closeDocsModal();
  const changelog = closeChangelogModal();
  return !!(docs || changelog);
}

function toggleSettings() {
  const covered = closeReaders();
  if (isOpen('settings-modal')) {
    // Un lecteur les couvrait : le fermer suffit à les montrer.
    if (!covered) byId<HTMLButtonElement>('btn-close-settings').click();
    return;
  }
  // Le bouton, et non la fenêtre : il rafraîchit aussi ce qu'elle montre.
  byId<HTMLButtonElement>('btn-open-settings').click();
}

function toggleDocs() {
  if (closeDocsModal()) return;
  closeChangelogModal();
  openDocsModal();
}

/** Le champ de recherche de ce qui est à l'écran, s'il y en a un. */
function focusSearch() {
  if (isOpen('docs-modal')) return;
  let field = byId<HTMLInputElement>('changelog-search-input');
  if (!isOpen('changelog-modal')) {
    if (isOpen('settings-modal')) return;
    field = byId<HTMLInputElement>('search-input');
  }
  if (!field || field.disabled) return;
  field.scrollIntoView({ block: 'nearest' });
  field.focus();
  field.select();
}

function actionFor(e: KeyboardEvent) {
  if (e.altKey || e.shiftKey) return null;
  const command = e.ctrlKey || e.metaKey;
  if (e.key === 'F1' && !command) return toggleDocs;
  if (!command) return null;
  if (e.key === ',') return toggleSettings;
  if (e.key.toLowerCase() === 'f' && inApp()) return focusSearch;
  return null;
}

/** Branche le module sur la page ; appelé par boot.ts, dans l'ordre de la page. */
export function start(): void {
  document.addEventListener('keydown', (e) => {
    const action = e.key ? actionFor(e) : null;
    if (!action) return;
    e.preventDefault();
    if (!e.repeat && !isBusy()) action();
  });

  // Les raccourcis de l'application ne valent rien dans un navigateur.
  if (!inApp()) document.querySelectorAll<HTMLElement>('[data-app-shortcut]').forEach((row) => row.remove());
}
