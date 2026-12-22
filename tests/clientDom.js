/**
 * Vérifie que le tableau de bord ne demande que des éléments qui existent.
 *
 * `byId('volume-slider')` promet deux choses au reste du code : l'élément est
 * dans index.html, et c'est bien un curseur. TypeScript le croit sur parole —
 * il ne lit pas la page. Un identifiant renommé d'un seul côté passerait donc
 * la vérification des types, puis ferait échouer tout un module à l'ouverture.
 *
 * On relit ici chaque appel, et on le confronte au balisage. Les identifiants
 * composés (`byId(`preload-${liste}-count`)`) ne se lisent pas dans le source :
 * il faut au moins un élément qui leur corresponde.
 */
const fs = require('fs');
const path = require('path');
const { clientText, loadedByPage } = require('./support/clientModule');

const ROOT = path.join(__dirname, '..');
const CLIENT = path.join(ROOT, 'src', 'web', 'client');
const MARKUP = fs
  .readFileSync(path.join(ROOT, 'src', 'web', 'public', 'index.html'), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
let passed = 0;
const check = (label, ok, detail = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? 'ok   ' : 'FAIL '} ${label}${detail ? ` — ${detail}` : ''}`);
};

/** Les balises que désignent les types du DOM ; `HTMLElement` les accepte toutes. */
const TAGS = {
  HTMLAnchorElement: 'a',
  HTMLImageElement: 'img',
  HTMLLinkElement: 'link',
  SVGGElement: 'g',
  SVGSVGElement: 'svg',
};
const tagOf = (type) => TAGS[type] || /^(?:HTML|SVG)(\w+)Element$/.exec(type)?.[1].toLowerCase();

/** Chaque identifiant de la page, avec sa balise. */
const page = new Map();
const twice = [];
for (const [, tag, id] of MARKUP.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*?\sid="([^"]+)"/g)) {
  if (page.has(id)) twice.push(id);
  page.set(id, tag.toLowerCase());
}

console.log('\n=== Les éléments que le tableau de bord demande ===\n');

check('la page déclare ses identifiants une seule fois', twice.length === 0, twice.join(', '));

const names = fs
  .readdirSync(CLIENT)
  .filter((file) => /^\w+\.ts$/.test(file))
  .map((file) => file.replace('.ts', ''));

const absent = [];
const wrongTag = [];
let asked = 0;
for (const name of names) {
  for (const [, type, quote, id] of clientText(name).matchAll(/\bbyId(?:<(\w+)>)?\(\s*(['`])([^'`]+)\2\s*,?\s*\)/g)) {
    asked++;
    const pattern = id.replace(/[-.]/g, '\\$&').replace(/\$\{[^}]+\}/g, '\\w+');
    const found = [...page].filter(([known]) =>
      quote === '`' ? new RegExp(`^${pattern}$`).test(known) : known === id,
    );
    if (found.length === 0) absent.push(`${name}.ts : ${id}`);
    const expected = type && type !== 'HTMLElement' ? tagOf(type) : null;
    for (const [known, tag] of found)
      if (expected && tag !== expected) wrongTag.push(`${name}.ts : ${known} est un <${tag}>, pas un <${expected}>`);
  }
}

check('les appels à byId sont bien relus', asked > 300, `${asked} appels`);
check('chaque élément demandé est dans la page', absent.length === 0, absent.join(' | '));
check('  … avec la balise annoncée', wrongTag.length === 0, wrongTag.join(' | '));

/*
 * Un module que personne n'importe, ou que boot.ts oublie de mettre en route,
 * ne lève aucune erreur : sa fonction manque, simplement.
 */
const idle = names.filter((name) => !['head', 'main', 'boot'].includes(name) && !loadedByPage(name));
const TYPES_ONLY = new Set(names.filter((name) => !/^export (?!type|interface)|^import '/m.test(clientText(name))));
const forgotten = idle.filter((name) => !TYPES_ONLY.has(name) && name !== 'app');
check('chaque module est livré et mis en route', forgotten.length === 0, forgotten.join(', '));

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed ? 1 : 0);
