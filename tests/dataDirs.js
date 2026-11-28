/**
 * Vérifie les dossiers de données — utils/dataDirs.js.
 *
 * L'application de bureau lance le bot avec `%APPDATA%\Interactive Music Player`
 * comme répertoire de travail et `IMP_HEAVY_DIR` vers `%LOCALAPPDATA%` : le
 * cache, les imports et les téléchargements doivent suivre cette variable, et
 * rester sous `data/` sans elle, comme depuis un clone du dépôt.
 */
const path = require('path');

const dataDirs = require('../src/utils/dataDirs');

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

console.log('\n=== Dossiers de données ===\n');

const data = path.join(process.cwd(), 'data');
check('les données légères sont sous data/', dataDirs.DATA_DIR === data, dataDirs.DATA_DIR);

{
  const env = {};
  check('sans IMP_HEAVY_DIR, les données lourdes restent sous data/', dataDirs.heavyDir(env) === data);
  check('  … cache', dataDirs.cacheDir(env) === path.join(data, 'cache'));
  check('  … imports', dataDirs.uploadsDir(env) === path.join(data, 'uploads'));
  check('  … téléchargements', dataDirs.downloadsDir(env) === path.join(data, 'downloads'));
  check('une valeur vide vaut une absence', dataDirs.heavyDir({ IMP_HEAVY_DIR: '   ' }) === data);
}

{
  const heavy = path.resolve(path.join(path.sep, 'tmp', 'imp-heavy'));
  const env = { IMP_HEAVY_DIR: heavy };
  check('IMP_HEAVY_DIR désigne le dossier des données lourdes', dataDirs.heavyDir(env) === heavy);
  check('  … cache', dataDirs.cacheDir(env) === path.join(heavy, 'cache'));
  check('  … imports', dataDirs.uploadsDir(env) === path.join(heavy, 'uploads'));
  check('  … téléchargements', dataDirs.downloadsDir(env) === path.join(heavy, 'downloads'));
}

check(
  'un chemin relatif part de la racine partagée',
  dataDirs.heavyDir({ IMP_HEAVY_DIR: 'lourd' }) === path.join(process.cwd(), 'lourd'),
);

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed === 0 ? 0 : 1);
