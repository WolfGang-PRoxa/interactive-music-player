/**
 * Vérifie utils/youtubeiStartup.js : ce que l'extracteur YouTube ne coûte plus
 * au démarrage.
 *
 *  - jsdom n'est pas lu tant que personne ne s'en sert, y compris quand
 *    discord-player-youtubei est chargé ; il l'est, entier, au premier usage.
 *  - Une session youtubei.js reçoit un cache disque pour le lecteur de YouTube,
 *    et seulement pour lui (pas de données de session gardées). Une session
 *    qui apporte son propre cache le garde.
 *  - Le dossier ne garde que les lecteurs les plus récents.
 *
 * Aucun accès au réseau : `Innertube.create` est remplacé par un faux qui note
 * ce qu'il reçoit.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { types } = require('util');

const startup = require('../src/utils/youtubeiStartup');

let failed = 0;
let passed = 0;
const check = (label, ok, detail = '') => {
  if (ok) {
    passed++;
    console.log(`  ok    ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
};

(async () => {
  console.log('\n=== jsdom différé ===\n');

  check('le remplaçant est posé', startup.deferJsdom() === true);
  check('un second appel ne pose rien de plus', startup.deferJsdom() === false);
  const jsdomPath = require.resolve('jsdom');
  check('le cache ne contient que le remplaçant', types.isProxy(require.cache[jsdomPath].exports));

  require('discord-player-youtubei');
  check('discord-player-youtubei se charge sans lire jsdom', !startup.jsdomLoaded());
  const jsdomFiles = () => Object.keys(require.cache).filter((f) => f.includes(`${path.sep}jsdom${path.sep}`)).length;
  check('… aucun de ses fichiers n’est dans le cache', jsdomFiles() === 1, `${jsdomFiles()} entrée(s)`);

  const stub = require('jsdom');
  const { JSDOM } = stub;
  check('le premier usage charge le vrai jsdom', typeof JSDOM === 'function' && startup.jsdomLoaded());
  const dom = new JSDOM('<p>ok</p>');
  check('… qui fonctionne', dom.window.document.querySelector('p').textContent === 'ok');
  dom.window.close();
  check(
    '… et que require rend désormais tel quel',
    !types.isProxy(require('jsdom')) && require('jsdom').JSDOM === JSDOM,
  );

  console.log('\n=== Cache du lecteur YouTube ===\n');

  // Comme l'extracteur (discord-player-youtubei, dist/index.js) : par
  // `require`. Sous tsx, `import()` rendrait une autre instance du module.
  const yt = require('youtubei.js');
  const Innertube = yt.Innertube;
  const realCreate = Innertube.create;
  const received = [];
  Innertube.create = async function fakeCreate(options) {
    received.push(options);
    return { options };
  };

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-yt-cache-'));
  const cacheDir = path.join(dir, 'youtubei');
  check('le cache est mis en place', startup.installPlayerCache(cacheDir) === true);
  check('… son dossier est créé', fs.existsSync(cacheDir));
  check('… et un second appel ne l’enveloppe pas deux fois', startup.installPlayerCache(cacheDir) === true);

  // Comme l'extracteur : `cache: undefined` explicite, après ses autres options.
  await (yt.default || Innertube).create({ retrieve_player: true, cache: undefined, generate_session_locally: false });
  const given = received[0] || {};
  check('une session sans cache en reçoit un', !!given.cache && given.cache instanceof yt.UniversalCache);
  check(
    '… sur le disque, dans le dossier prévu',
    given.cache && path.resolve(given.cache.cache_dir) === path.resolve(cacheDir),
  );
  check('… pour le lecteur seulement', given.enable_session_cache === false);
  check('… et ses autres options passent', given.retrieve_player === true && given.generate_session_locally === false);
  check('l’export par défaut de youtubei.js est la même classe', (yt.default || Innertube) === Innertube);

  const own = new yt.UniversalCache(false);
  await Innertube.create({ cache: own });
  check(
    'une session qui apporte son cache le garde',
    received[1].cache === own && received[1].enable_session_cache === undefined,
  );

  console.log('\n=== Lecteurs gardés ===\n');

  const prune = path.join(dir, 'prune');
  fs.mkdirSync(prune);
  const names = ['a', 'b', 'c', 'd', 'e'];
  names.forEach((name, i) => {
    const file = path.join(prune, name);
    fs.writeFileSync(file, name);
    const t = new Date(Date.UTC(2026, 0, 1 + i));
    fs.utimesSync(file, t, t);
  });
  startup.prunePlayers(prune);
  const left = fs.readdirSync(prune).sort();
  check(
    `les ${startup.KEPT_PLAYERS} plus récents restent`,
    left.join() === ['c', 'd', 'e'].slice(-startup.KEPT_PLAYERS).join(),
    left.join(),
  );
  startup.prunePlayers(path.join(dir, 'absent'));
  check('un dossier absent ne lève rien', true);

  Innertube.create = realCreate;
  fs.rmSync(dir, { recursive: true, force: true });

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed === 0 ? 0 : 1);
})();
