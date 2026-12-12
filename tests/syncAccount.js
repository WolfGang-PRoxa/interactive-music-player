/**
 * Vérifie le compte et la synchronisation entre PC (src/sync/) et le bouton
 * de don masquable (src/utils/support.js), avec un faux service en mémoire et
 * deux faux PC.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const items = require('../src/sync/items');
const { SyncEngine } = require('../src/sync/engine');
const { SyncError } = require('../src/sync/client');
const support = require('../src/utils/support');
const { syncCallbackPage } = require('../src/sync/callbackPage');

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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-sync-'));
const quietLog = { info() {}, warn() {}, error() {} };

/** Les dossiers des fichiers d'un faux PC. */
const dirsOf = (root) => ({
  uploads: path.join(root, 'uploads'),
  downloads: path.join(root, 'downloads'),
  cache: path.join(root, 'cache'),
});

/** Base de données minimale, avec les méthodes de synchronisation de Database.js. */
class FakeDatabase {
  constructor() {
    this.playlists = [];
    this.trackQuality = {};
    this.trackLoudness = {};
    this.bridges = {};
    this.guilds = new Map();
    this.listeners = [];
  }
  changed() {
    for (const l of this.listeners) l();
  }
  onChange(l) {
    this.listeners.push(l);
  }
  getSyncSource() {
    return {
      playlists: this.playlists,
      trackQuality: this.trackQuality,
      trackLoudness: this.trackLoudness,
      bridges: this.bridges,
      guilds: [...this.guilds.entries()],
    };
  }
  setSyncedPlaylist(p) {
    const i = this.playlists.findIndex((x) => x.id === p.id);
    if (i >= 0) this.playlists[i] = p;
    else this.playlists.push(p);
    this.changed();
  }
  removeSyncedPlaylist(id) {
    this.playlists = this.playlists.filter((p) => p.id !== id);
    this.changed();
  }
  setSyncedPlaylistOrder(order) {
    const map = new Map(this.playlists.map((p) => [p.id, p]));
    const next = [];
    for (const id of order) if (map.has(id)) (next.push(map.get(id)), map.delete(id));
    this.playlists = [...next, ...map.values()];
    this.changed();
  }
  setSyncedTrackData({ trackQuality, trackLoudness, bridges }) {
    Object.assign(this, { trackQuality, trackLoudness, bridges });
    this.changed();
  }
  setSyncedGuildSettings(id, values) {
    this.guilds.set(id, { ...(this.guilds.get(id) || {}), ...values });
    this.changed();
  }
}

/** Le service, en mémoire : mêmes règles d'envoi que cloudflare/src/index.ts (base, 409). */
function fakeService() {
  const blobs = new Map();
  const list = new Map();
  const identities = [{ id: 'github:194086681', provider: 'github', name: 'WolfGang-PRoxa' }];
  const conflict = () => new SyncError('changed', { status: 409, code: 'conflict' });
  return {
    list,
    identities,
    online: true,
    serviceUrl: () => 'https://imp.example',
    signInUrl: ({ provider, port, nonce }) =>
      `https://imp.example/v1/auth/login?provider=${provider}&port=${port}&nonce=${nonce}`,
    async exchange(code, nonce, token) {
      if (code !== 'good-code') throw new SyncError('Unknown or expired sign-in code', { status: 400 });
      if (token) return { linked: true };
      return {
        token: `key-${nonce.slice(0, 4)}`,
        account: { id: 'acct1', identity: 'github:194086681', provider: 'github', name: 'WolfGang-PRoxa' },
        device: { id: 'dev', name: 'PC' },
      };
    },
    async account() {
      if (!this.online) throw new SyncError('offline', { code: 'offline' });
      return { account: { id: 'acct1' }, identities, used: 10, quota: 100, devices: [] };
    },
    async startLink(token, body) {
      return { url: `https://imp.example/link?nonce=${body.nonce}` };
    },
    async listItems() {
      return { items: [...list.entries()].map(([key, hash]) => ({ key, hash })) };
    },
    async readBlob(token, hash) {
      return blobs.get(hash);
    },
    async putItem(token, key, json, hash, base) {
      if ((list.get(key) || '') !== (base || '')) throw conflict();
      if (items.hashOf(json) !== hash) throw new SyncError('hash', { status: 400 });
      blobs.set(hash, json);
      list.set(key, hash);
      return { key, hash };
    },
    async deleteItem(token, key, base) {
      if ((list.get(key) || '') !== base) throw conflict();
      list.delete(key);
      return { key, hash: null };
    },
    async signOut() {
      return { ok: true };
    },
    async removeIdentity() {
      return this.account();
    },
  };
}

function pc(name, service) {
  const root = path.join(tmp, name);
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  const database = new FakeDatabase();
  const engine = new SyncEngine({
    database,
    dataDir: path.join(root, 'data'),
    client: service,
    log: quietLog,
    dirs: dirsOf(root),
    device: name,
  });
  engine.port = 4321;
  return { root, database, engine };
}

async function signIn(machine) {
  const url = machine.engine.beginSignIn('github');
  const nonce = new URL(url).searchParams.get('nonce');
  return machine.engine.finishSignIn('good-code', nonce);
}

/** Quelques tours, comme les tours que le moteur se programme lui-même après une fusion. */
async function syncUntilQuiet(engine) {
  for (let i = 0; i < 3; i++) await engine.sync();
  engine.stop();
}

(async () => {
  console.log('\n=== Éléments ===\n');

  const dirs = dirsOf('/pc-a');
  const upload = path.join(dirs.uploads, '3f2a-titre.mp3');
  const portable = items.toPortable({ url: upload, other: '/elsewhere/x.mp3', web: 'https://x.y/z' }, dirs);
  check(
    'un fichier du dossier des fichiers part sous forme portable',
    portable.url === 'imp-file:uploads/3f2a-titre.mp3',
  );
  check(
    '… un autre chemin et une adresse partent tels quels',
    portable.other === '/elsewhere/x.mp3' && portable.web === 'https://x.y/z',
  );
  const back = items.toLocal(portable, dirsOf('/pc-b'));
  check(
    '… et revient dans le dossier des fichiers de l’autre PC',
    back.url === path.join('/pc-b', 'uploads', '3f2a-titre.mp3'),
  );
  check(
    'une forme portable piégée reste inerte',
    items.toLocal('imp-file:uploads/../x', dirs) === 'imp-file:uploads/../x',
  );
  check(
    'les clés des réglages par piste suivent aussi',
    Object.keys(items.toPortable({ [upload]: 1 }, dirs))[0] === 'imp-file:uploads/3f2a-titre.mp3',
  );

  const built = items.buildItems(
    {
      playlists: [{ id: 'playlist_1_1', name: 'A', tracks: [{ url: upload }] }],
      trackQuality: { [upload]: { audio: '320' } },
      trackLoudness: {},
      bridges: {},
      guilds: [['123456789012345678', { baseVolume: 40, defaultVoiceChannelId: '9', ownerOnly: true }]],
    },
    dirs,
  );
  check(
    'éléments : une playlist, l’ordre, les pistes, un serveur',
    [...built.keys()].sort().join(',') === 'guild:123456789012345678,playlist:playlist_1_1,playlists,tracks',
  );
  const guild = built.get('guild:123456789012345678').value;
  check(
    '… le salon par défaut et les réglages propres à l’installation ne partent pas',
    guild.baseVolume === 40 && !('defaultVoiceChannelId' in guild) && !('ownerOnly' in guild),
  );

  const copy = items.resolveConflict(
    'playlist:p1',
    { id: 'p1', name: 'Mix', tracks: [1] },
    { id: 'p1', name: 'Mix', tracks: [2] },
    () => 'abcd',
  );
  check(
    'conflit sur une playlist : le service gagne, la version d’ici est gardée à côté',
    copy.value.tracks[0] === 2 &&
      copy.extra[0].key === 'playlist:p1_abcd' &&
      copy.extra[0].value.name === 'Mix (other PC)',
  );
  check(
    'une modification l’emporte sur une suppression',
    items.resolveConflict('playlist:p1', undefined, { id: 'p1' }).value.id === 'p1' &&
      items.resolveConflict('playlist:p1', { id: 'p1' }, undefined).value.id === 'p1',
  );
  check(
    'conflit sur l’ordre : celui du service, puis les playlists d’ici',
    items.resolveConflict('playlists', ['a', 'c'], ['b', 'a']).value.join() === 'b,a,c',
  );

  console.log('\n=== Synchronisation entre deux PC ===\n');

  const service = fakeService();
  const a = pc('a', service);
  const b = pc('b', service);

  const result = await signIn(a);
  check('connexion : le code est échangé contre la clé du poste', result.ok && a.engine.signedIn);
  check(
    '… la clé est gardée dans data/sync-account.json',
    JSON.parse(fs.readFileSync(path.join(a.root, 'data', 'sync-account.json'), 'utf8')).token.startsWith('key-'),
  );
  check('un retour sans nonce attendu est refusé', !(await a.engine.finishSignIn('good-code', 'unknown-nonce')).ok);

  a.database.playlists.push({
    id: 'p1',
    name: 'Rock',
    tracks: [{ title: 'One', url: path.join(a.root, 'uploads', 'one.mp3') }],
  });
  a.database.guilds.set('42', { baseVolume: 30 });
  await syncUntilQuiet(a.engine);
  check(
    'le premier PC envoie ses playlists et ses réglages',
    service.list.has('playlist:p1') && service.list.has('guild:42'),
  );

  await signIn(b);
  await syncUntilQuiet(b.engine);
  const received = b.database.playlists.find((p) => p.id === 'p1');
  check(
    'le second PC les reçoit',
    received && received.name === 'Rock' && b.database.guilds.get('42').baseVolume === 30,
  );
  check(
    '… avec le chemin du fichier dans son propre dossier',
    received && received.tracks[0].url === path.join(b.root, 'uploads', 'one.mp3'),
  );
  check('… et la piste y est signalée comme étant sur un autre PC', items.isElsewhereFile(received.tracks[0]));

  received.name = 'Rock 2';
  await syncUntilQuiet(b.engine);
  await syncUntilQuiet(a.engine);
  check('un renommage sur le second PC arrive sur le premier', a.database.playlists[0].name === 'Rock 2');

  a.database.playlists[0].name = 'From A';
  b.database.playlists[0].name = 'From B';
  await syncUntilQuiet(a.engine);
  await syncUntilQuiet(b.engine);
  await syncUntilQuiet(a.engine);
  const names = (db) =>
    db.playlists
      .map((p) => p.name)
      .sort()
      .join(' | ');
  check(
    'modifiée des deux côtés : rien n’est perdu',
    names(b.database) === 'From A | From B (other PC)',
    names(b.database),
  );
  check('… et les deux PC finissent d’accord', names(a.database) === names(b.database), names(a.database));

  a.database.playlists = a.database.playlists.filter((p) => p.name !== 'From A');
  await syncUntilQuiet(a.engine);
  await syncUntilQuiet(b.engine);
  check('une suppression passe d’un PC à l’autre', !b.database.playlists.some((p) => p.name === 'From A'));

  console.log('\n=== Bouton de don ===\n');

  const env = { WOLFGANG_PROXA_DIR: path.join(tmp, 'publisher') };
  check(
    'sans propriétaire reconnu : affiché, pas d’option',
    JSON.stringify(support.supportView({ owner: false, master: true }, env)) ===
      JSON.stringify({ url: support.SUPPORT_URL, hidden: false, canHide: false }),
  );
  support.setHidden(true, env);
  const file = JSON.parse(fs.readFileSync(path.join(env.WOLFGANG_PROXA_DIR, 'soutien.json'), 'utf8'));
  check('le choix va dans le fichier commun soutien.json ({ "masque": true })', file.masque === true);
  check('le propriétaire ne le voit plus', support.supportView({ owner: true, master: true }, env).hidden === true);
  check('un invité le voit toujours', support.supportView({ owner: true, master: false }, env).hidden === false);
  check(
    'un autre utilisateur du PC le voit toujours',
    support.supportView({ owner: false, master: true }, env).hidden === false,
  );
  check(
    'propriétaire : identité GitHub 194086681 liée au compte',
    support.isOwnerAccount({ identities: [{ id: 'google:1' }, { id: 'github:194086681' }] }),
  );
  check(
    '… pas une connexion Google seule, ni un autre compte GitHub',
    !support.isOwnerAccount({ identities: [{ id: 'google:1' }] }) &&
      !support.isOwnerAccount({ identities: [{ id: 'github:1' }] }) &&
      !support.isOwnerAccount(null),
  );
  a.engine.info = null;
  check('le moteur reconnaît le propriétaire par le service', await a.engine.isOwner());
  service.online = false;
  const offline = pc('c', service);
  await signIn(offline).catch(() => {});
  offline.engine.info = null;
  check('… mais pas hors ligne', !(await offline.engine.isOwner()));
  service.online = true;

  console.log('\n=== Page de retour ===\n');
  check('en anglais par défaut', /Signed in/.test(syncCallbackPage({ ok: true, kind: 'signin' }, 'en-US')));
  check(
    'en français pour un navigateur français',
    /Connexion réussie/.test(syncCallbackPage({ ok: true }, 'fr-FR,fr;q=0.9')),
  );
  check(
    'le message d’erreur est échappé',
    !/<script>/.test(syncCallbackPage({ ok: false, message: '<script>x</script>' }, 'en')),
  );

  await a.engine.signOut();
  check(
    'déconnexion : la clé est oubliée',
    !a.engine.signedIn && !fs.existsSync(path.join(a.root, 'data', 'sync-account.json')),
  );

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
