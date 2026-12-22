/**
 * headBridge — Les modules chargés dans l'en-tête, vus du reste de la page.
 *
 * Les importer directement en ferait une seconde copie, avec son propre état.
 */
export const { deviceMode, theme, linkBot } = window.impHead;
