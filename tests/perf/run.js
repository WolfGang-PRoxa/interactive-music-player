/**
 * Lance tous les tests de performance, chacun dans son propre processus (un
 * module déjà chargé par l'un fausserait les temps de l'autre), puis résume.
 *
 * Usage : npm run test:perf [-- --only startup,state] [-- --runs 5]
 *
 * Les seuils sont les objectifs du plan d'accélération (budgets.js) : tant que
 * le plan n'est pas appliqué, des lignes OVER sont attendues. Ce script n'entre
 * donc pas encore dans `npm test`.
 */
const cp = require('child_process');
const path = require('path');
const { parseArgs } = require('./lib');

const SUITES = ['startup', 'youtube', 'state', 'audio', 'dashboard'];

const args = parseArgs();
const only = typeof args.only === 'string' ? args.only.split(',') : SUITES;
const passThrough = process.argv.slice(2).filter((a, i, all) => a !== '--only' && all[i - 1] !== '--only');

let over = 0;
const summary = [];
for (const suite of SUITES.filter((s) => only.includes(s))) {
  const res = cp.spawnSync(
    process.execPath,
    [...process.execArgv, path.join(__dirname, `${suite}.js`), ...passThrough],
    {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  // Les messages des bibliothèques (youtubei.js…) ne sont pas le rapport.
  const lines = (res.stdout || '').split('\n').filter((l) => !/^\[YOUTUBEJS\]/.test(l));
  process.stdout.write(lines.join('\n'));
  if (res.status !== 0 && !/OVER/.test(res.stdout || '')) process.stdout.write(res.stderr || '');
  const count = lines.filter((l) => /^ {2}OVER/.test(l)).length;
  over += count;
  summary.push(`${suite}: ${res.status === 0 ? 'ok' : count ? `${count} au-dessus du seuil` : 'échec'}`);
}

console.log(`\n=== ${summary.join(' · ')} ===`);
process.exit(over ? 1 : 0);
