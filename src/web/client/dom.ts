/**
 * dom — Accès aux éléments de la page.
 */

/** L'élément en plein écran, sous le nom que lui donne chaque navigateur. */
export function fullscreenElement(): Element | null {
  return document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || null;
}

/**
 * Un élément écrit dans index.html, désigné par son identifiant.
 *
 * Il n'est pas vérifié à l'exécution : tests/clientDom.js s'assure que chaque
 * identifiant demandé ici existe dans la page, avec la bonne balise. Un élément
 * créé par le code, qui peut donc manquer, passe par `document.getElementById`.
 */
export function byId<T extends Element = HTMLElement>(id: string): T {
  return document.getElementById(id) as unknown as T;
}
