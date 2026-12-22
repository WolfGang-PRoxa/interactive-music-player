/**
 * Regroupe le tableau de bord (src/web/client/) en deux fichiers que la page
 * charge : `head.js`, dans l'en-tête, et `app.js`, en bas de page.
 *
 *   node tools/build-client.js [dossier src/web]
 *
 * Trois appels :
 *  - `npm run dev` et `npm start` : le serveur s'en charge (src/web/clientBuild.ts),
 *    et reconstruit à chaque modification ;
 *  - l'application livrée : desktop/scripts/bundle-bot.js, avant d'en retirer
 *    le source ;
 *  - à la main, pour regarder le résultat.
 *
 * Le code n'est pas raccourci : les noms restent lisibles dans les erreurs que
 * la page envoie au journal (src/web/client/clientErrors.ts).
 */
'use strict';

const path = require('path');

const WEB = path.join(__dirname, '..', 'src', 'web');

/**
 * @param {string} [webDir] - Le dossier `src/web` à construire
 */
function clientOptions(webDir = WEB) {
  return {
    entryPoints: { head: path.join(webDir, 'client', 'head.ts'), app: path.join(webDir, 'client', 'main.ts') },
    outdir: path.join(webDir, 'public', 'build'),
    bundle: true,
    platform: 'browser',
    // Safari 16 : le plus ancien moteur que visent déjà les styles (color-mix).
    target: ['es2022', 'safari16'],
    format: 'iife',
    charset: 'utf8',
    legalComments: 'none',
    logLevel: 'warning',
    // Écrit en dur : le bot livré n'a pas de tsconfig.json.
    tsconfigRaw: { compilerOptions: { strict: true, target: 'ES2022' } },
  };
}

module.exports = { clientOptions };

if (require.main === module) {
  const webDir = process.argv[2] ? path.resolve(process.argv[2]) : WEB;
  require('esbuild')
    .build(clientOptions(webDir))
    .catch(() => process.exit(1));
}
