/**
 * Outils communs des tests de performance (tests/perf/).
 *
 * Une mesure de temps isolée ne prouve rien : le disque, le réseau, le
 * ramasse-miettes et les autres programmes la font varier du simple au double.
 * Chaque mesure est donc répétée, la première exécution (mise en route) est
 * écartée quand elle n'est pas l'objet de la mesure, et on retient la médiane
 * et le 90e centile. Les seuils (budgets.js) portent sur la médiane.
 *
 * Les grandeurs qui ne dépendent pas de la machine — nombre de modules
 * chargés, taille d'un message — sont comptées exactement : ce sont elles qui
 * peuvent entrer un jour dans `npm test` sans le rendre capricieux.
 */
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..', '..');

/** Médiane, 90e centile, minimum et maximum d'une série. */
function summarize(values) {
  const sorted = [...values].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return { median: NaN, p90: NaN, min: NaN, max: NaN, runs: 0 };
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { median, p90: at(0.9), min: sorted[0], max: sorted[sorted.length - 1], runs: sorted.length };
}

/**
 * Surveille la boucle d'événements : le plus long blocage observé.
 *
 * Un minuteur de 10 ms qui arrive en retard de X ms signifie que rien d'autre
 * — ni une requête du tableau de bord, ni une trame audio — n'a pu passer
 * pendant X ms.
 */
function eventLoopMonitor(periodMs = 10) {
  let worst = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    worst = Math.max(worst, now - last - periodMs);
    last = now;
  }, periodMs);
  return {
    reset() {
      worst = 0;
      last = performance.now();
    },
    get worst() {
      return Math.max(0, worst);
    },
    stop() {
      clearInterval(timer);
      // Un blocage qui finit juste avant l'arrêt n'a pas encore été vu par le minuteur.
      worst = Math.max(worst, performance.now() - last - periodMs);
      return Math.max(0, worst);
    },
  };
}

/** Exécute `fn` `runs` fois (après `warmup` tours écartés) et rend les durées en ms. */
function timeRuns(fn, { runs = 20, warmup = 2 } = {}) {
  for (let i = 0; i < warmup; i++) fn();
  const out = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    fn();
    out.push(performance.now() - t);
  }
  return out;
}

const fmt = (v, digits = 0) => (Number.isFinite(v) ? v.toFixed(digits) : '—');

/**
 * Résultat d'un test : une liste de mesures, chacune comparée à son seuil.
 *
 * `budget` est un plafond (la mesure doit rester en dessous). Sans seuil, la
 * mesure est rapportée sans verdict : c'est une observation.
 */
class Report {
  constructor(suite) {
    this.suite = suite;
    this.rows = [];
  }

  add(name, value, { unit = 'ms', budget = null, digits = 0, detail = '' } = {}) {
    const verdict = budget === null || !Number.isFinite(value) ? 'info' : value <= budget ? 'ok' : 'OVER';
    this.rows.push({ name, value, unit, budget, digits, detail, verdict });
  }

  skip(name, reason) {
    this.rows.push({ name, value: NaN, unit: '', budget: null, digits: 0, detail: reason, verdict: 'skip' });
  }

  print() {
    console.log(`\n${this.suite}`);
    for (const r of this.rows) {
      const value = `${fmt(r.value, r.digits)} ${r.unit}`.trim();
      const budget = r.budget === null ? '' : ` (seuil ${fmt(r.budget, r.digits)} ${r.unit})`;
      const tag = { ok: '  ok  ', OVER: '  OVER', info: '  ·   ', skip: '  skip' }[r.verdict];
      console.log(`${tag}  ${r.name}: ${value}${budget}${r.detail ? ` — ${r.detail}` : ''}`);
    }
  }

  get over() {
    return this.rows.filter((r) => r.verdict === 'OVER').length;
  }

  toJSON() {
    return {
      suite: this.suite,
      rows: this.rows.map(({ name, value, unit, budget, verdict }) => ({ name, value, unit, budget, verdict })),
    };
  }
}

/** Options de la ligne de commande : `--runs 5`, `--save`, `--node <exe>`… */
function parseArgs(argv = process.argv.slice(2)) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[key] = true;
    else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

/** Un dossier de travail jetable, avec son sous-dossier `data`. */
function scratchDir(prefix) {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), prefix));
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  return dir;
}

/**
 * Arguments de Node qui lancent un script du bot (`index`, `deploy-commands`).
 * Le bot livré est compilé (`src/index.js`) ; le dépôt porte le source
 * TypeScript (`src/index.ts`), exécuté à travers tsx — comme le fait
 * l'application (desktop/src/main/botLayout.ts, scriptArgs).
 *
 * @param {string} bot - Dossier du bot
 * @param {string} [name]
 * @returns {string[]}
 */
function botScript(bot, name = 'index') {
  const js = path.join(bot, 'src', `${name}.js`);
  if (fs.existsSync(js)) return [js];
  // Résolu depuis le bot : le processus tourne dans un dossier jetable, d'où
  // le nom « tsx » seul ne mènerait à rien.
  const tsx = pathToFileURL(require.resolve('tsx', { paths: [bot] })).href;
  return ['--import', tsx, path.join(bot, 'src', `${name}.ts`)];
}

module.exports = { ROOT, summarize, eventLoopMonitor, timeRuns, fmt, Report, parseArgs, scratchDir, botScript };
