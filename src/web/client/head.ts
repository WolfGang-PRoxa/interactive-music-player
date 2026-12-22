/**
 * head — Ce qui se charge dans l'en-tête de la page, regroupé dans
 * `public/build/head.js`.
 *
 * clientErrors en tout premier : il écoute les erreurs, et une exception levée
 * au chargement d'un script arriverait sinon avant qu'on écoute. deviceMode et
 * theme ensuite, avant le premier rendu : plus bas, on verrait la mise en page
 * bureau ou le thème sombre s'afficher, puis changer.
 *
 * Le reste du tableau de bord est un autre fichier : il retrouve ces modules
 * par `window.impHead` (headBridge.ts), et non par une seconde copie.
 */
import { start as startClientErrors, linkBot } from './clientErrors';
import { deviceMode, start as startDeviceMode } from './deviceMode';
import { start as startTheme, theme } from './theme';

startClientErrors();
startDeviceMode();
startTheme();

const head = { deviceMode, theme, linkBot };
export type ImpHead = typeof head;
window.impHead = head;
