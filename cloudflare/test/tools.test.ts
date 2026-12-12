import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountIdValid,
  base64url,
  deviceName,
  googleIdentity,
  identityIdValid,
  itemKeyValid,
  readState,
  signState,
} from '../src/tools.ts';

test('clés des éléments acceptées et refusées', () => {
  for (const k of [
    'playlists',
    'tracks',
    'playlist:playlist_1765530000000_42',
    'playlist:A_b-9',
    'guild:123456789012345678',
  ])
    assert.equal(itemKeyValid(k), true, k);
  for (const k of [
    '',
    'playlist:',
    'playlist:../x',
    'playlist:a/b',
    'playlist:a b',
    'playlistss',
    'guild:abc',
    'guild:',
    'base',
    'playlist:' + 'x'.repeat(121),
    42,
    null,
  ])
    assert.equal(itemKeyValid(k), false, String(k));
});

test('identifiants de compte et d’identité', () => {
  for (const id of ['github:194086681', 'google:110248495921238986420', 'Ab3_-xYz09QwErTy'])
    assert.equal(accountIdValid(id), true, id);
  for (const id of ['github:abc', 'gitlab:1', 'google:', 'google:a/b', 'court', 'Ab3_-xYz09QwErTy!', 42])
    assert.equal(accountIdValid(id), false, String(id));
  assert.equal(identityIdValid('github:1'), true);
  assert.equal(identityIdValid('Ab3_-xYz09QwErTy'), false);
});

test('état de connexion signé : relu tel quel, refusé si modifié, expiré ou incomplet', async () => {
  const state = {
    provider: 'google' as const,
    port: 4317,
    nonce: 'abcdefghijklmnopqrstuvwxyz',
    device: 'PC',
    expire: Date.now() + 60_000,
  };
  const signed = await signState(state, 'secret');
  assert.deepEqual(await readState(signed, 'secret'), state);
  assert.equal(await readState(signed, 'autre-secret'), null);
  const [body, sig] = signed.split('.');
  assert.equal(await readState(`${body}x.${sig}`, 'secret'), null);
  assert.equal(await readState(signed, 'secret', Date.now() + 120_000), null);
  assert.equal(await readState(await signState({ ...state, port: 80 }, 'secret'), 'secret'), null);
  // @ts-expect-error fournisseur inconnu
  assert.equal(await readState(await signState({ ...state, provider: 'gitlab' }, 'secret'), 'secret'), null);
});

test('nom du poste nettoyé', () => {
  assert.equal(deviceName('  PC-AORUS\n '), 'PC-AORUS');
  assert.equal(deviceName(''), 'PC');
  assert.equal(deviceName('x'.repeat(100)).length, 60);
});

function idToken(claims: Record<string, unknown>): string {
  const part = (o: unknown) => base64url(new TextEncoder().encode(JSON.stringify(o)));
  return `${part({ alg: 'RS256' })}.${part(claims)}.signature`;
}

test('identité Google lue dans le jeton d’identité', () => {
  const now = Date.now();
  const good = {
    iss: 'https://accounts.google.com',
    aud: 'client.apps.googleusercontent.com',
    sub: '110248495921238986420',
    email: 'personne@example.com',
    email_verified: true,
    exp: Math.floor(now / 1000) + 3600,
  };
  assert.deepEqual(googleIdentity(idToken(good), 'client.apps.googleusercontent.com', now), {
    id: '110248495921238986420',
    name: 'personne@example.com',
  });
  // Adresse non vérifiée : non affichée.
  assert.equal(
    googleIdentity(idToken({ ...good, email_verified: false }), 'client.apps.googleusercontent.com', now)?.name,
    'Google 986420',
  );
  for (const bad of [
    { ...good, iss: 'https://evil.example' },
    { ...good, aud: 'autre-client' },
    { ...good, exp: Math.floor(now / 1000) - 10 },
    { ...good, sub: undefined },
  ])
    assert.equal(googleIdentity(idToken(bad), 'client.apps.googleusercontent.com', now), null);
  assert.equal(googleIdentity('pas-un-jeton', 'client.apps.googleusercontent.com', now), null);
});
