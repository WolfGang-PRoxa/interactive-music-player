/**
 * Regroupe le bot livré en un seul fichier JavaScript.
 *
 *   node desktop/scripts/bundle-bot.js [dossier du bot]   (par défaut desktop/.bot)
 *
 * Appelé par stage-bot.js, une fois le bot copié et ses dépendances
 * installées. Seul le bot LIVRÉ est regroupé : le dépôt garde un fichier par
 * module, et un clone lancé par `npm start` charge ses fichiers comme avant.
 *
 * ## Pourquoi
 *
 * Le bot lisait plus de 2 000 fichiers JavaScript au démarrage, et en cherchait
 * 9 000 qui n'existent pas (la résolution des `require`). Sous Windows, quand le
 * PC vient de démarrer, chacun passe par l'antivirus : 15 à 18 s jusqu'à
 * « Ready! », contre 1 s pour un redémarrage (journal du 12/12/2026). Regroupé,
 * le bot lit un seul gros fichier.
 *
 * ## Comment
 *
 Le bot est écrit en TypeScript : esbuild le compile en le regroupant. Les
 * deux points d'entrée que lance l'application, `src/index` et
 * `src/deploy-commands`, deviennent chacun un fichier JavaScript regroupé,
 * `src/index.js` et `src/deploy-commands.js`, puis le source TypeScript est
 * retiré du bot livré. Tout le reste de `src/` et `node_modules/` reste en
 * place, pour deux raisons :
 *
 *  - les fichiers qui ne sont pas du code (pages du tableau de bord, langues,
 *    binaires de FFmpeg et yt-dlp, modules natifs) sont lus là où ils sont ;
 *  - les modules laissés hors du regroupement (EXTERNAL) se chargent comme
 *    avant.
 *
 * Le tableau de bord (src/web/client/) est construit au même moment, dans
 * `src/web/public/build/` : l'application n'en livre pas le source.
 *
 * Dans un fichier unique, `__dirname` vaudrait partout le dossier du fichier
 * regroupé : `src/web/WebServer.ts` chercherait sa page dans `src/public`.
 * Chaque module reçoit donc son propre `__dirname` (et `__filename`,
 * `import.meta.url`), celui de son fichier d'origine, calculé à l'exécution
 * depuis l'emplacement du fichier regroupé.
 *
 * tests/perf/startup.js --bot desktop/.bot mesure le résultat.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { clientOptions } = require('../../tools/build-client');

const REPO = path.resolve(__dirname, '..', '..');

/**
 * Modules laissés hors du regroupement, chargés depuis node_modules comme
 * avant.
 *
 *  - Natifs ou à binaires : ils lisent un fichier voisin (`.node`, `.wasm`,
 *    exécutable) ou le désignent par son chemin.
 *  - `jsdom` : chargé seulement s'il sert (src/utils/youtubeiStartup.ts), il ne
 *    doit pas grossir le fichier lu à chaque lancement.
 *  - `file-type` : src/utils/fileTypeCompat.ts lui substitue une façade dans le
 *    cache de `require`, que seul un vrai `require` voit.
 *  - `unfetch` : branche morte d'isomorphic-unfetch (navigateur), introuvable.
 */
const EXTERNAL = [
  'better-sqlite3',
  'ffmpeg-static',
  'youtube-dl-exec',
  'mediaplex',
  '@snazzah/davey',
  'opusscript',
  'libsodium-wrappers',
  'jsdom',
  'file-type',
  'unfetch',
];

/** Nom, au sommet du fichier regroupé, du dossier où il se trouve. */
const ROOT_SYMBOL = '__impBundleDir';

/** Chemin relatif écrit avec des `/`, entre guillemets. */
const relative = (from, to) => JSON.stringify(path.relative(from, to).split(path.sep).join('/'));

/**
 * Rend à chaque module son `__dirname`, son `__filename` et son
 * `import.meta.url` d'origine.
 *
 * @param {string} outDir - Dossier du fichier regroupé
 */
function originalPaths(outDir) {
  return {
    name: 'original-paths',
    setup(build) {
      build.onLoad({ filter: /\.(c|m)?[jt]s$/ }, async (args) => {
        // Les déclarations de types ne sont jamais chargées : rien à compiler.
        if (args.path.endsWith('.d.ts')) return undefined;
        const source = await fs.promises.readFile(args.path, 'utf8');
        const usesDir = /\b__dirname\b/.test(source);
        const usesFile = /\b__filename\b/.test(source);
        const usesMeta = /\bimport\.meta\.url\b/.test(source);
        if (!usesDir && !usesFile && !usesMeta) return undefined;

        const dir = `require("path").join(${ROOT_SYMBOL}, ${relative(outDir, path.dirname(args.path))})`;
        const file = `require("path").join(${ROOT_SYMBOL}, ${relative(outDir, args.path)})`;
        let contents = source;
        let prelude = '';
        // Un module qui déclare lui-même ces noms (repli ESM) garde les siens.
        if (usesDir && !/\b(var|let|const)\s+__dirname\b/.test(source)) prelude += `var __dirname = ${dir};`;
        if (usesFile && !/\b(var|let|const)\s+__filename\b/.test(source)) prelude += `var __filename = ${file};`;
        if (usesMeta)
          contents = contents.replace(/\bimport\.meta\.url\b/g, `require("url").pathToFileURL(${file}).href`);
        // Une directive (« use strict ») doit rester en tête.
        const directive = contents.match(/^(\s*(['"])use strict\2;?)/);
        if (directive) contents = directive[1] + prelude + contents.slice(directive[1].length);
        else contents = prelude + contents;
        return { contents, loader: /\.(c|m)?ts$/.test(args.path) ? 'ts' : 'js' };
      });
    },
  };
}

/**
 * Les `import` du bot vers des paquets se résolvent comme des `require`.
 *
 * Le bot reste un programme CommonJS : en développement, tsx change ses
 * `import` en `require`, et un paquet livré en deux versions (ESM et CJS) y
 * donne sa version CJS. esbuild, lui, prendrait la version ESM pour un
 * `import` : deux copies du même paquet cohabiteraient alors — celle que
 * requièrent les dépendances et la nôtre —, et la version ESM de
 * @discordjs/voice ne démarre même pas une fois regroupée.
 */
function importsAsRequire(srcDir) {
  return {
    name: 'imports-as-require',
    setup(build) {
      build.onResolve({ filter: /^[^./]/ }, async (args) => {
        if (args.kind !== 'import-statement' || args.pluginData === 'as-require') return undefined;
        if (
          !args.importer.startsWith(srcDir + path.sep) ||
          args.importer.includes(`${path.sep}node_modules${path.sep}`)
        )
          return undefined;
        return build.resolve(args.path, {
          kind: 'require-call',
          resolveDir: args.resolveDir,
          importer: args.importer,
          pluginData: 'as-require',
        });
      });
    },
  };
}

/** Points d'entrée lancés par l'application, sans extension, depuis `src/`. */
const ENTRIES = ['index', 'deploy-commands'];

/** Le source d'un point d'entrée : `.ts`, ou `.js` pour un bot pas encore converti. */
function entrySource(srcDir, name) {
  const ts = path.join(srcDir, `${name}.ts`);
  return fs.existsSync(ts) ? ts : path.join(srcDir, `${name}.js`);
}

/** Retire le source TypeScript du bot livré, une fois regroupé : il ne sert plus. */
function removeTypeScript(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removeTypeScript(full);
      // Un dossier qui ne contenait que du TypeScript (déjà regroupé) ne sert plus à rien.
      if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
    } else if (/\.(c|m)?ts$/.test(entry.name)) fs.rmSync(full);
  }
}

/**
 * @param {string} botDir - Le bot copié et installé (desktop/.bot)
 * @returns {Promise<{ bytes: number, inputs: number }>} Taille et nombre de modules de `src/index.js`
 */
async function bundleBot(botDir) {
  const esbuild = require(require.resolve('esbuild', { paths: [path.join(REPO, 'desktop')] }));
  const srcDir = path.join(botDir, 'src');
  const built = [];
  for (const name of ENTRIES) {
    const entry = entrySource(srcDir, name);
    const outfile = path.join(srcDir, `${name}.bundle.js`);
    const result = await esbuild.build({
      entryPoints: [entry],
      outfile,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      // file-type et quelques autres ne s'ouvrent à `require` que sous cette condition.
      conditions: ['module-sync'],
      external: EXTERNAL,
      minifySyntax: true,
      minifyWhitespace: true,
      legalComments: 'none',
      banner: { js: `var ${ROOT_SYMBOL} = __dirname;` },
      plugins: [importsAsRequire(srcDir), originalPaths(srcDir)],
      metafile: true,
      logLevel: 'error',
    });
    built.push({ name, entry, outfile, inputs: Object.keys(result.metafile.inputs).length });
  }

  const webDir = path.join(srcDir, 'web');
  await esbuild.build(clientOptions(webDir));
  fs.rmSync(path.join(webDir, 'client'), { recursive: true });

  // L'application lance toujours src/index.js et src/deploy-commands.js.
  removeTypeScript(srcDir);
  for (const { name, outfile } of built) fs.renameSync(outfile, path.join(srcDir, `${name}.js`));
  const index = path.join(srcDir, 'index.js');
  return { bytes: fs.statSync(index).size, inputs: built[0].inputs };
}

module.exports = { bundleBot, EXTERNAL };

if (require.main === module) {
  const botDir = path.resolve(process.argv[2] || path.join(REPO, 'desktop', '.bot'));
  bundleBot(botDir)
    .then(({ bytes, inputs }) =>
      console.log(`[bundle] ${inputs} modules → src/index.js, ${(bytes / 1048576).toFixed(1)} MB`),
    )
    .catch((err) => {
      console.error(`[bundle] ${err.stack || err.message}`);
      process.exit(1);
    });
}
