/**
 * Démarrage du bot : combien de temps avant que le tableau de bord réponde,
 * puis avant que le lecteur soit prêt.
 *
 * Sur le PC de Romain (Ryzen 9, SSD NVMe), le journal du 11-12/12 montre 15 à
 * 18 s du lancement à « Ready! » quand la machine vient de démarrer, contre
 * 1 s pour un redémarrage depuis le tableau de bord. Même code, mêmes
 * données : l'écart vient de la lecture des fichiers à froid (cache disque
 * vide, analyse antivirus de chaque fichier lu). Le bot en lit plus de 2 500 au
 * démarrage. Ce test mesure donc à la fois le temps et ce qui le cause : le
 * nombre de modules chargés.
 *
 * Étapes relevées (ms depuis le lancement du processus, vues par le bot) :
 *   listen  — le serveur du tableau de bord écoute
 *   player  — le lecteur et ses extracteurs sont prêts (session YouTube comprise)
 * et, vu de l'extérieur, `reachable` : le port répond (ce qu'attend la coquille).
 *
 * Usage :
 *   node tests/perf/startup.js [--runs 5] [--cold] [--bot <dossier>] [--node <exe>]
 *     --cold   copie le bot dans un dossier neuf avant la 1re exécution : des
 *              fichiers jamais lus, comme après un redémarrage du PC
 *              (sous Windows, Defender les analyse alors tous)
 *     --bot    dossier du bot à mesurer (par défaut ce dépôt ; pour l'appli
 *              installée : …\resources\bot)
 *     --node   exécutable à utiliser ; un .exe d'Electron est lancé avec
 *              ELECTRON_RUN_AS_NODE=1, comme le fait l'application
 *     --json   écrit le résultat brut sur stdout
 *     --bundled  le bot mesuré est regroupé (desktop/.bot) : seuils de modules
 *              propres au fichier unique (budgets.startupBundled)
 *     --structural  seuls les comptes (modules, jsdom) ont un seuil : les
 *              temps sont rapportés sans verdict. Pour la CI, dont les
 *              machines varient (desktop.yml vérifie ainsi le bot livré)
 */
const cp = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { performance } = require('perf_hooks');
const { ROOT, summarize, Report, parseArgs, scratchDir, botScript } = require('./lib');
const budgets = require('./budgets');

const PROBE = path.join(__dirname, 'startupProbe.js');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function portAnswers(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/** Une exécution du bot jusqu'à « lecteur prêt ». */
async function runOnce({ bot, node, heavy }) {
  const work = scratchDir('imp-perf-start-');
  const port = await freePort();
  const isElectron = /electron|\.exe$/i.test(path.basename(node)) && node !== process.execPath;
  const env = {
    ...process.env,
    DISCORD_TOKEN: 'perf.invalid.token',
    PORT: String(port),
    HOST: '127.0.0.1',
    IMP_LOG_DIR: path.join(work, 'logs'),
    // Les fichiers lourds (caches) survivent d'un lancement à l'autre, comme
    // dans la vraie vie : le cache du lecteur YouTube en fait partie.
    IMP_HEAVY_DIR: heavy,
    // Pas d'onglet de navigateur ouvert à chaque exécution.
    AUTO_OPEN_DASHBOARD: 'false',
  };
  for (const key of ['IMP_SUPERVISOR', 'IMP_RESTART']) delete env[key];
  if (isElectron) env.ELECTRON_RUN_AS_NODE = '1';

  const started = performance.now();
  const child = cp.spawn(node, ['-r', PROBE, ...botScript(bot)], {
    cwd: work,
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });

  let reachable = null;
  let polling = true;
  (async () => {
    while (polling) {
      if (await portAnswers(port)) {
        reachable = performance.now() - started;
        return;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
  })();

  let stderr = '';
  const result = await new Promise((resolve) => {
    child.stderr.on('data', (c) => {
      stderr += c;
      const m = stderr.match(/PERF-STARTUP (\{.*\})/);
      if (m) resolve(JSON.parse(m[1]));
    });
    child.once('exit', () => {
      const m = stderr.match(/PERF-STARTUP (\{.*\})/);
      resolve(m ? JSON.parse(m[1]) : { failed: true, tail: stderr.split('\n').slice(-15).join('\n') });
    });
  });
  polling = false;
  // Sous Windows, le journal reste verrouillé tant que le bot vit : attendre
  // sa fin avant d'effacer le dossier de travail.
  if (child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((r) => child.once('exit', r));
    child.kill();
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
  }
  try {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (e) {}
  return {
    ...result,
    reachable: reachable === null ? NaN : Math.round(reachable),
    wall: Math.round(performance.now() - started),
  };
}

/** Copie le bot (code + node_modules) dans un dossier neuf : des fichiers jamais lus. */
function freshCopy(bot) {
  const dest = fs.mkdtempSync(path.join(require('os').tmpdir(), 'imp-perf-cold-'));
  for (const entry of ['src', 'node_modules', 'package.json', 'tsconfig.json']) {
    if (!fs.existsSync(path.join(bot, entry))) continue;
    fs.cpSync(path.join(bot, entry), path.join(dest, entry), { recursive: true, dereference: false });
  }
  return dest;
}

async function main() {
  const args = parseArgs();
  const runs = Number(args.runs) || 5;
  const node = typeof args.node === 'string' ? args.node : process.execPath;
  let bot = typeof args.bot === 'string' ? path.resolve(args.bot) : ROOT;
  const report = new Report('Démarrage du bot');

  if (!fs.existsSync(path.join(bot, 'node_modules'))) {
    report.skip('démarrage', `pas de node_modules dans ${bot}`);
    report.print();
    return report;
  }

  const heavy = fs.mkdtempSync(path.join(require('os').tmpdir(), 'imp-perf-heavy-'));
  // Mise en route : remplit les caches du bot (lecteur YouTube) et, sans
  // --cold, le cache disque du système pour les exécutions suivantes.
  await runOnce({ bot, node, heavy });

  let cold = null;
  let copy = null;
  if (args.cold) {
    copy = freshCopy(bot);
    bot = copy;
    cold = await runOnce({ bot, node, heavy });
  }

  const samples = [];
  for (let i = 0; i < runs; i++) samples.push(await runOnce({ bot, node, heavy }));
  if (copy) fs.rmSync(copy, { recursive: true, force: true });
  fs.rmSync(heavy, { recursive: true, force: true });

  const failed = samples.find((s) => s.failed || s.timeout);
  if (failed) {
    console.error(failed.tail || JSON.stringify(failed));
    report.add('exécutions réussies', samples.filter((s) => !s.failed && !s.timeout).length, {
      unit: `/ ${runs}`,
      budget: runs - 1,
    });
  }

  const pick = (key) => summarize(samples.map((s) => s[key]));
  let b = args.bundled ? { ...budgets.startup, ...budgets.startupBundled } : budgets.startup;
  if (args.structural) b = { ...b, reachableMs: null, playerReadyMs: null, maxEventLoopBlockMs: null };
  if (cold) {
    report.add('à froid : port ouvert', cold.reachable, { detail: 'fichiers jamais lus' });
    report.add('à froid : lecteur prêt', cold.player);
    report.add('à froid : plus long blocage de la boucle', cold.maxEventLoopBlockMs);
  }
  const listen = pick('listen');
  const reachable = pick('reachable');
  const player = pick('player');
  report.add('port du tableau de bord ouvert (médiane)', reachable.median, {
    budget: b.reachableMs,
    detail: `p90 ${Math.round(reachable.p90)} ms`,
  });
  report.add('serveur à l’écoute, vu du bot (médiane)', listen.median, { detail: `p90 ${Math.round(listen.p90)} ms` });
  report.add('lecteur prêt (médiane)', player.median, {
    budget: b.playerReadyMs,
    detail: `p90 ${Math.round(player.p90)} ms`,
  });
  report.add('plus long blocage après l’ouverture du port', pick('maxEventLoopBlockMs').median, {
    budget: b.maxEventLoopBlockMs,
    detail: 'le tableau de bord ne répond pas pendant ce temps',
  });
  report.add('modules chargés avant l’ouverture du port', pick('modulesAtListen').median, {
    unit: 'fichiers',
    budget: b.modulesAtListen,
  });
  report.add('modules chargés au total (lecteur prêt)', pick('modulesAtPlayer').median, {
    unit: 'fichiers',
    budget: b.modulesAtPlayer,
    detail: 'CommonJS ; hors regroupement, youtubei.js ajoute ~650 modules ESM',
  });
  report.add('jsdom chargé sans être utilisé', samples.some((s) => s.jsdomLoaded) ? 1 : 0, {
    unit: '',
    budget: b.jsdomLoaded,
    detail: '~650 fichiers, ne sert qu’aux jetons PoToken (désactivés)',
  });

  if (args.json) console.log(JSON.stringify({ cold, samples }, null, 2));
  report.print();
  return report;
}

if (require.main === module) {
  main().then((r) => process.exit(r.over ? 1 : 0));
}

module.exports = { main };
