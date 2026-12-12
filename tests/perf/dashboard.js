/**
 * Le tableau de bord dans le navigateur : chargement de la page, puis repos.
 *
 * La page compte une cinquantaine de scripts et quinze feuilles de style, sans
 * regroupement ni compression, et plusieurs animations (favicon, particules,
 * boutons de l'en-tête). Le test mesure :
 *   - le chargement d'un onglet neuf jusqu'à l'événement `load` ;
 *   - les « tâches longues » (> 50 ms) pendant ce chargement : la page ne
 *     répond pas aux clics pendant ce temps ;
 *   - l'occupation du fil principal au repos, une fois la page chargée : ce
 *     que coûtent les animations quand personne ne touche à rien.
 *
 * Le bot est démarré sans connexion Discord (tests/perf/startupProbe.js) : la
 * page est celle d'avant « Ready! », qui charge les mêmes fichiers.
 *
 * Demande Playwright et son Chromium ; sans eux, le test est sauté. Les temps
 * d'un Chromium sans carte graphique (CI, conteneur) sont plus longs que ceux
 * de l'application de bureau, qui dessine avec le GPU.
 *
 * Usage : node tests/perf/dashboard.js [--runs 5] [--bot <dossier du bot, ex. desktop/.bot>]
 */
/* global window -- les fonctions passées à page.evaluate s’exécutent dans la page. */
const cp = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { ROOT, summarize, Report, parseArgs, scratchDir } = require('./lib');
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

async function startBot(bot = ROOT) {
  const work = scratchDir('imp-perf-dash-');
  const port = await freePort();
  const env = { ...process.env, DISCORD_TOKEN: 'perf.invalid.token', PORT: String(port), HOST: '127.0.0.1' };
  Object.assign(env, { IMP_LOG_DIR: path.join(work, 'logs'), PERF_KEEP_ALIVE: '1', AUTO_OPEN_DASHBOARD: 'false' });
  const child = cp.spawn(process.execPath, ['-r', PROBE, path.join(bot, 'src', 'index.js')], {
    cwd: work,
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let err = '';
  await new Promise((resolve, reject) => {
    child.stderr.on('data', (c) => {
      err += c;
      if (/PERF-STARTUP/.test(err)) resolve();
    });
    child.once('exit', () => reject(new Error(`le bot s'est arrêté :\n${err.split('\n').slice(-10).join('\n')}`)));
  });
  const token = fs.readFileSync(path.join(work, 'data', 'dashboard-token'), 'utf8').trim();
  return {
    url: `http://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`,
    stop() {
      child.kill();
      try {
        fs.rmSync(work, { recursive: true, force: true });
      } catch (e) {}
    },
  };
}

async function main() {
  const args = parseArgs();
  const runs = Number(args.runs) || 5;
  const report = new Report('Tableau de bord (navigateur)');

  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch (err) {
    report.skip('tableau de bord', 'Playwright non installé');
    report.print();
    return report;
  }

  const bot = await startBot(typeof args.bot === 'string' ? path.resolve(args.bot) : ROOT);
  const browser = await chromium.launch();
  try {
    const loads = [];
    const longTotals = [];
    const longest = [];
    let requests = 0;
    let bytes = 0;
    let idleBusy = NaN;

    for (let i = 0; i <= runs; i++) {
      const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.__perfLongTasks = [];
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) window.__perfLongTasks.push(e.duration);
        }).observe({ type: 'longtask', buffered: true });
      });
      await page.goto(bot.url, { waitUntil: 'load' });
      const nav = await page.evaluate(() => {
        const n = performance.getEntriesByType('navigation')[0];
        const res = performance.getEntriesByType('resource');
        return {
          load: n.loadEventEnd,
          requests: res.length + 1,
          bytes: res.reduce((a, r) => a + (r.decodedBodySize || 0), n.decodedBodySize || 0),
          longTasks: window.__perfLongTasks,
        };
      });
      if (i > 0) {
        // Le 1er tour met en route le serveur et le navigateur : écarté.
        loads.push(nav.load);
        longTotals.push(nav.longTasks.reduce((a, b) => a + b, 0));
        longest.push(nav.longTasks.length ? Math.max(...nav.longTasks) : 0);
        requests = nav.requests;
        bytes = nav.bytes;
      }
      if (i === runs) {
        // Repos : 2 s pour finir les animations d'arrivée, puis 5 s mesurées.
        const cdp = await context.newCDPSession(page);
        await cdp.send('Performance.enable');
        await page.waitForTimeout(2000);
        const before = await taskSeconds(cdp);
        await page.waitForTimeout(5000);
        const after = await taskSeconds(cdp);
        idleBusy = ((after - before) / 5) * 100;
      }
      await context.close();
    }

    const load = summarize(loads);
    report.add('chargement d’un onglet neuf (médiane)', load.median, {
      budget: budgets.dashboard.loadMs,
      detail: `p90 ${Math.round(load.p90)} ms, ${requests} requêtes, ${Math.round(bytes / 1024)} Ko`,
    });
    report.add('tâches longues pendant le chargement (total)', summarize(longTotals).median, {
      detail: `la plus longue ${Math.round(summarize(longest).median)} ms`,
    });
    report.add('fil principal occupé au repos', idleBusy, {
      unit: '%',
      digits: 1,
      budget: budgets.dashboard.idleBusyPercent,
      detail: 'animations, minuteries',
    });
  } finally {
    await browser.close();
    bot.stop();
  }

  report.print();
  return report;
}

async function taskSeconds(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((m) => m.name === 'TaskDuration')?.value || 0;
}

if (require.main === module) {
  main()
    .then((r) => process.exit(r.over ? 1 : 0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { main };
