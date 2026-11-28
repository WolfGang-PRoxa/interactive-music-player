/**
 * Le menu des versions ne montre pas deux fois la même release.
 *
 * Sous l'application de bureau, le code de base est la release que
 * l'installeur a déployée : le menu la montre sous « vX.Y.Z — installée avec
 * l'application ». La même release, proposée au téléchargement, ne doit pas
 * apparaître une seconde fois. Voir withoutBundledDuplicate dans
 * src/versioning/index.js.
 */

const assert = require('assert');
const path = require('path');

const { withoutBundledDuplicate } = require(path.join(__dirname, '..', 'src', 'versioning'));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ok    ${name}`);
    passed++;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed++;
  }
}

const entry = (tag, installed = false) => ({ tag, installed });
const tags = (list) => list.map((e) => e.tag);
const releases = [entry('v0.0.6'), entry('v0.0.5'), entry('v0.0.4')];

console.log('\nLe menu des versions ne montre pas deux fois la même release\n');

test("la release déjà posée par l'installeur n'est plus proposée", () => {
  assert.deepStrictEqual(tags(withoutBundledDuplicate(releases, { bundled: true, packageVersion: '0.0.6' })), [
    'v0.0.5',
    'v0.0.4',
  ]);
});

test('un numéro de version écrit avec un « v » est reconnu aussi', () => {
  assert.deepStrictEqual(tags(withoutBundledDuplicate(releases, { bundled: true, packageVersion: 'v0.0.5' })), [
    'v0.0.6',
    'v0.0.4',
  ]);
});

test('une copie déjà présente dans versions/ reste listée', () => {
  const list = [entry('v0.0.6', true), entry('v0.0.5')];
  assert.deepStrictEqual(tags(withoutBundledDuplicate(list, { bundled: true, packageVersion: '0.0.6' })), [
    'v0.0.6',
    'v0.0.5',
  ]);
});

test('un clone de développement garde toute la liste', () => {
  assert.deepStrictEqual(tags(withoutBundledDuplicate(releases, { bundled: false, packageVersion: '0.0.6' })), [
    'v0.0.6',
    'v0.0.5',
    'v0.0.4',
  ]);
});

test('sans numéro de version connu, rien ne disparaît', () => {
  assert.strictEqual(withoutBundledDuplicate(releases, { bundled: true, packageVersion: null }).length, 3);
});

console.log(`\n=== ${passed} passed, ${failed} failed ===`);
process.exit(failed ? 1 : 0);
