/**
 * Vérifie src/commands/index.ts : la liste des commandes suit le dossier.
 *
 * Les commandes étaient trouvées par `readdirSync`. Elles sont désormais
 * listées en toutes lettres, pour que le bot livré puisse être regroupé en un
 * seul fichier (desktop/scripts/stage-bot.js). Un fichier ajouté au dossier et
 * oublié dans la liste ne lèverait aucune erreur : la commande manquerait,
 * simplement. Ce test le voit.
 */
const fs = require('fs');
const path = require('path');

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

console.log('\n=== Liste des commandes ===\n');

const dir = path.join(__dirname, '..', 'src', 'commands');
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
  .map((f) => f.slice(0, -3))
  .sort();
const listed = Object.keys(require(dir).default).sort();

check(
  'chaque fichier du dossier est listé',
  files.every((f) => listed.includes(f)),
  files.filter((f) => !listed.includes(f)).join(', '),
);
check(
  'chaque entrée de la liste a son fichier',
  listed.every((f) => files.includes(f)),
  listed.filter((f) => !files.includes(f)).join(', '),
);

const source = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
for (const name of listed) {
  check(`« ${name} » est requis par un chemin écrit en toutes lettres`, source.includes(`require('./${name}')`));
}

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed === 0 ? 0 : 1);
