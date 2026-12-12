import { test } from 'node:test';
import assert from 'node:assert/strict';

import { homePage, privacyPage } from '../src/privacy.ts';

test('pages publiques en anglais, version française sous /fr', async () => {
  const home = await homePage('en').text();
  assert.match(home, /<html lang="en">/);
  assert.match(home, /Interactive Music Player account service/);
  assert.match(home, /href="\/fr"/);
  assert.doesNotMatch(home, /Règles de confidentialité/);

  const privacy = await privacyPage('en').text();
  assert.match(privacy, /<html lang="en">/);
  assert.match(privacy, /Privacy policy/);
  assert.doesNotMatch(privacy, /Ce qui est conservé/);
  assert.match(privacy, /href="\/fr\/privacy"/);

  const french = await privacyPage('fr').text();
  assert.match(french, /<html lang="fr">/);
  assert.match(french, /Règles de confidentialité/);
  assert.doesNotMatch(french, /What is stored/);
  assert.equal(privacyPage('fr').headers.get('Content-Language'), 'fr');
});
