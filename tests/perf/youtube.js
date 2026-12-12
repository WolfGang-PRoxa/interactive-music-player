/**
 * Session YouTube : ce que coûte sa création à chaque lancement du bot.
 *
 * `discord-player-youtubei` crée sa session youtubei.js avec
 * `retrieve_player: true` et sans cache : à chaque lancement, le lecteur de
 * YouTube (un script de plusieurs Mo) est retéléchargé puis analysé, en un seul
 * bloc synchrone. Pendant ce bloc, le bot ne répond à rien — ni au tableau de
 * bord, ni à Discord.
 *
 * Ce test compare la création telle qu'elle se fait aujourd'hui à une création
 * avec le cache disque de youtubei.js (le lecteur analysé est gardé tant que
 * YouTube n'en publie pas un nouveau).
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

    const today = [];
    for (let i = 0; i < runs; i++) today.push(await create(Innertube, {}));
    const t = summarize(today.map((r) => r.ms));
    const tb = summarize(today.map((r) => r.block));
    report.add('création comme aujourd’hui (médiane)', t.median, {
      detail: `p90 ${Math.round(t.p90)} ms, à chaque lancement`,
    });
    report.add('blocage de la boucle pendant la création', tb.median, { detail: 'lecteur YouTube analysé d’un bloc' });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-perf-yt-'));
    const first = await create(Innertube, { cache: new yt.UniversalCache(true, dir) });
    const warm = [];
    for (let i = 0; i < runs; i++) warm.push(await create(Innertube, { cache: new yt.UniversalCache(true, dir) }));
    fs.rmSync(dir, { recursive: true, force: true });
    const w = summarize(warm.map((r) => r.ms));
    const wb = summarize(warm.map((r) => r.block));
    report.add('avec cache disque, 1re fois', first.ms, { detail: 'nouveau lecteur publié par YouTube' });
    report.add('avec cache disque, lancements suivants (médiane)', w.median, {
      budget: budgets.youtube.sessionWarmMs,
      detail: `p90 ${Math.round(w.p90)} ms`,
    });
    report.add('blocage de la boucle, cache disque', wb.median, { budget: budgets.youtube.sessionWarmBlockMs });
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
