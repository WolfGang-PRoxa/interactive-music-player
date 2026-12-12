/**
 * Session YouTube : ce que coûte sa création à chaque lancement du bot.
 *
 * `discord-player-youtubei` crée sa session youtubei.js avec
 * `retrieve_player: true` et sans cache. Jusqu'en 0.3.0, à chaque lancement, le lecteur de
 * YouTube (un script de plusieurs Mo) est retéléchargé puis analysé, en un seul
 * bloc synchrone. Pendant ce bloc, le bot ne répond à rien — ni au tableau de
 * bord, ni à Discord.
 *
 * Ce test compare la création sans cache (0.3.0) à la création avec le cache
 * que pose le bot (src/utils/youtubeiStartup.js) : le lecteur analysé est gardé
 * sur le disque tant que YouTube n'en publie pas un nouveau.
 *
 * Il demande l'accès à YouTube ; sans réseau, il est sauté.
 *
 * Usage : node tests/perf/youtube.js [--runs 3]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRequire } = require('module');
const { performance } = require('perf_hooks');
const { ROOT, summarize, eventLoopMonitor, Report, parseArgs } = require('./lib');
const budgets = require('./budgets');

const requireFromRoot = createRequire(path.join(ROOT, 'package.json'));

async function create(Innertube, options) {
  const monitor = eventLoopMonitor(5);
  const t = performance.now();
  await Innertube.create({ retrieve_player: true, generate_session_locally: false, ...options });
  const ms = performance.now() - t;
  return { ms, block: monitor.stop() };
}

async function main() {
  const args = parseArgs();
  const runs = Number(args.runs) || 3;
  const report = new Report('Session YouTube (youtubei.js)');

  let yt;
  const tRequire = performance.now();
  try {
    yt = requireFromRoot('youtubei.js');
  } catch (err) {
    report.skip('session YouTube', `youtubei.js introuvable : ${err.message}`);
    report.print();
    return report;
  }
  report.add('chargement de youtubei.js', performance.now() - tRequire, {
    detail: '~650 modules ESM lus de façon synchrone',
  });
  const Innertube = yt.Innertube || yt.default;

  // Les messages de youtubei.js sur la console ne sont pas l'objet du test.
  const warn = console.warn;
  console.warn = () => {};
  try {
    try {
      await create(Innertube, { retrieve_player: false });
    } catch (err) {
      report.skip('session YouTube', `YouTube injoignable : ${err.message}`);
      report.print();
      return report;
    }

    // 0.3.0 : sans cache, le lecteur de YouTube est retéléchargé et réanalysé.
    const bare = [];
    for (let i = 0; i < runs; i++) bare.push(await create(Innertube, { cache: undefined }));
    const t = summarize(bare.map((r) => r.ms));
    const tb = summarize(bare.map((r) => r.block));
    report.add('sans cache, comme en 0.3.0 (médiane)', t.median, {
      detail: `p90 ${Math.round(t.p90)} ms, à chaque lancement`,
    });
    report.add('blocage de la boucle, sans cache', tb.median, { detail: 'lecteur YouTube analysé d’un bloc' });

    // Ce que fait le bot : src/utils/youtubeiStartup.js, appelé avant l'extracteur.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-perf-yt-'));
    const { installPlayerCache } = require(path.join(ROOT, 'src', 'utils', 'youtubeiStartup'));
    const realCreate = Innertube.create;
    installPlayerCache(path.join(dir, 'youtubei'));
    // L'extracteur passe `cache: undefined` explicitement.
    const first = await create(Innertube, { cache: undefined });
    const warm = [];
    for (let i = 0; i < runs; i++) warm.push(await create(Innertube, { cache: undefined }));
    Innertube.create = realCreate;
    fs.rmSync(dir, { recursive: true, force: true });
    const w = summarize(warm.map((r) => r.ms));
    const wb = summarize(warm.map((r) => r.block));
    report.add('avec le cache du bot, 1re fois', first.ms, { detail: 'nouveau lecteur publié par YouTube' });
    report.add('avec le cache du bot, lancements suivants (médiane)', w.median, {
      budget: budgets.youtube.sessionWarmMs,
      detail: `p90 ${Math.round(w.p90)} ms`,
    });
    report.add('blocage de la boucle, cache du bot', wb.median, { budget: budgets.youtube.sessionWarmBlockMs });
  } finally {
    console.warn = warn;
  }

  report.print();
  return report;
}

if (require.main === module) {
  main().then((r) => process.exit(r.over ? 1 : 0));
}

module.exports = { main };
