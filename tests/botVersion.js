/**
 * Vérifie la version annoncée — utils/version.js.
 *
 * L'application de bureau pose `IMP_PACKAGED=1` : le bot qu'elle livre est une
 * version publiée, nommée par son numéro. Sans elle, c'est du code en cours
 * d'écriture, et il doit le dire.
 */
const fs = require('fs');
const path = require('path');

const { currentVersion, versionLabel } = require('../src/utils/version');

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

console.log('\n=== Version annoncée ===\n');

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

{
  const v = currentVersion({ IMP_PACKAGED: '1' });
  check("livrée par l'application, c'est une version publiée", v.type === 'release', v.type);
  check('  … nommée par son numéro', v.tag === `v${pkg.version}`, v.tag);
  check('  … et ainsi annoncée', versionLabel(v) === `v${pkg.version}`, versionLabel(v));
}

{
  const v = currentVersion({});
  check("hors application, c'est du code en cours d'écriture", v.type === 'dev' && v.tag === 'dev');
  check('  … qui garde son numéro de base', v.packageVersion === pkg.version, v.packageVersion);
  check('  … et le dit', versionLabel(v) === `DEV (${pkg.version})`, versionLabel(v));
}

check('une autre valeur que « 1 » ne suffit pas', currentVersion({ IMP_PACKAGED: 'true' }).type === 'dev');

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed === 0 ? 0 : 1);
