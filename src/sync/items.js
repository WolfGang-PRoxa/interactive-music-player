/**
 * items — Ce que la synchronisation porte d'un PC à l'autre, découpé en éléments.
 *
 * Le service (cloudflare/) range des éléments JSON sous une clé :
 *
 *  - `playlist:<id>` : une playlist entière (nom, pistes, aiguillages) ;
 *  - `playlists` : l'ordre des playlists ;
 *  - `tracks` : les réglages par piste (`trackQuality`, `trackLoudness`, `bridges`) ;
 *  - `guild:<id>` : les réglages d'écoute d'un serveur Discord (SYNCED_GUILD_KEYS).
 *
 * Une playlist par élément : modifier l'une sur un PC n'écrase pas les autres.
 * Ne voyagent jamais : le jeton du bot, le propriétaire, les invités et leurs
 * droits, le salon par défaut, la position de lecture, les fichiers importés.
 *
 * ## Les fichiers importés
 *
 * Une piste importée est retenue par son chemin absolu, propre à chaque PC
 * (`C:\Users\…\uploads\3f2a-titre.mp3`). Pour que deux PC écrivent le même
 * élément, un chemin rangé dans le dossier actuel des fichiers (uploads,
 * downloads, cache : voir dataDirs) part sous une forme portable,
 * `imp-file:uploads/3f2a-titre.mp3`, et revient chez l'autre PC dans son
 * propre dossier. Le fichier lui-même ne voyage pas : absent, la piste est
 * signalée comme étant sur un autre PC (voir isElsewhereFile).
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dataDirs = require('../utils/dataDirs');

/** Réglages d'un serveur qui suivent d'un PC à l'autre ; les autres restent propres à l'installation. */
const SYNCED_GUILD_KEYS = [
  'duckingEnabled',
  'duckingLevel',
  'duckingDelay',
  'duckingFade',
  'baseVolume',
  'broadcastMode',
  'playbackSpeed',
  'mixEnabled',
  'mixDuration',
  'mixType',
  'lufsSyncEnabled',
  'lufsSyncTarget',
  'fadeinEnabled',
  'fadeinDuration',
  'fadeoutEnabled',
  'fadeoutDuration',
  'addTarget',
  'importFormat',
  'presenceDepartureDelay',
];

const FILE_PREFIX = 'imp-file:';
const FILE_FOLDERS = ['uploads', 'downloads', 'cache'];

function currentDirs(env) {
  return { uploads: dataDirs.uploadsDir(env), downloads: dataDirs.downloadsDir(env), cache: dataDirs.cacheDir(env) };
}

const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** `imp-file:uploads/nom.mp3` pour un fichier du dossier actuel des fichiers ; la valeur telle quelle sinon. */
function portableString(value, dirs) {
  if (typeof value !== 'string' || value.length < 4 || value.length > 1024) return value;
  if (!path.isAbsolute(value)) return value;
  const name = path.basename(value);
  const parent = path.dirname(value);
  for (const folder of FILE_FOLDERS) {
    if (samePath(parent, dirs[folder])) return `${FILE_PREFIX}${folder}/${name}`;
  }
  return value;
}

/** Le chemin sur ce PC d'une valeur portable ; la valeur telle quelle sinon. */
function localString(value, dirs) {
  if (typeof value !== 'string' || !value.startsWith(FILE_PREFIX)) return value;
  const m = value.slice(FILE_PREFIX.length).match(/^(uploads|downloads|cache)\/([^/\\]+)$/);
  if (!m || m[2] === '.' || m[2] === '..') return value;
  return path.join(dirs[m[1]], m[2]);
}

/** Copie profonde d'une donnée JSON où chaque chaîne (valeur ou clé) passe par `convert`. */
function mapStrings(value, convert) {
  if (typeof value === 'string') return convert(value);
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, convert));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[convert(k)] = mapStrings(v, convert);
    return out;
  }
  return value;
}

const toPortable = (value, dirs = currentDirs()) => mapStrings(value, (s) => portableString(s, dirs));
const toLocal = (value, dirs = currentDirs()) => mapStrings(value, (s) => localString(s, dirs));

/** Une piste importée dont le fichier n'est pas sur ce PC (reçue d'un autre PC, ou effacée). */
function isElsewhereFile(track, exists = fs.existsSync) {
  if (!track || typeof track.url !== 'string' || !path.isAbsolute(track.url)) return false;
  const folder = path.basename(path.dirname(track.url));
  return FILE_FOLDERS.includes(folder) && !exists(track.url);
}

const hashOf = (json) => crypto.createHash('sha256').update(json, 'utf8').digest('hex');

/** Les éléments de ce PC : Map clé → { value, json, hash }, valeur sous forme portable. */
function buildItems(source, dirs = currentDirs()) {
  const items = new Map();
  const put = (key, value) => {
    const json = JSON.stringify(value);
    items.set(key, { value: JSON.parse(json), json, hash: hashOf(json) });
  };
  const playlists = Array.isArray(source.playlists) ? source.playlists : [];
  for (const playlist of playlists) {
    if (playlist && typeof playlist.id === 'string' && /^[\w-]{1,120}$/.test(playlist.id))
      put(`playlist:${playlist.id}`, toPortable(playlist, dirs));
  }
  if (playlists.length > 0) put('playlists', playlists.map((p) => p && p.id).filter(Boolean));
  const tracks = toPortable(
    {
      trackQuality: source.trackQuality || {},
      trackLoudness: source.trackLoudness || {},
      bridges: source.bridges || {},
    },
    dirs,
  );
  if (Object.values(tracks).some((map) => Object.keys(map).length > 0)) put('tracks', tracks);
  for (const [guildId, settings] of source.guilds || []) {
    if (!/^\d{1,25}$/.test(String(guildId))) continue;
    const values = {};
    for (const k of SYNCED_GUILD_KEYS) if (settings[k] !== undefined) values[k] = settings[k];
    put(`guild:${guildId}`, values);
  }
  return items;
}

/** Ordre d'application : les playlists avant leur ordre, le reste ensuite. */
function keyRank(key) {
  if (key.startsWith('playlist:')) return 0;
  if (key === 'playlists') return 1;
  if (key === 'tracks') return 2;
  return 3;
}

/**
 * Pose sur ce PC la valeur d'un élément reçu (undefined : supprimé sur un autre PC).
 * @param {object} database Voir Database.js (setSyncedPlaylist…)
 */
function applyItem(database, key, value, dirs = currentDirs()) {
  if (key.startsWith('playlist:')) {
    const id = key.slice('playlist:'.length);
    if (value === undefined) return database.removeSyncedPlaylist(id);
    if (!value || typeof value !== 'object') return;
    return database.setSyncedPlaylist({ ...toLocal(value, dirs), id });
  }
  if (key === 'playlists') return Array.isArray(value) ? database.setSyncedPlaylistOrder(value) : undefined;
  if (key === 'tracks') return value ? database.setSyncedTrackData(toLocal(value, dirs)) : undefined;
  const guild = key.match(/^guild:(\d{1,25})$/);
  if (guild && value && typeof value === 'object') {
    const values = {};
    for (const k of SYNCED_GUILD_KEYS) if (value[k] !== undefined) values[k] = value[k];
    return database.setSyncedGuildSettings(guild[1], values);
  }
}

const deepEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Un élément changé des deux côtés depuis la dernière synchronisation.
 *
 * Rien n'est perdu : pour une playlist, la version du service gagne et celle
 * de ce PC est gardée à côté, sous un nouvel identifiant, avec « (other PC) »
 * après son nom ; une modification l'emporte sur une suppression. Les autres
 * éléments se fusionnent (ordre, réglages par piste) ou suivent le service
 * (réglages d'un serveur).
 *
 * @param {string} key
 * @param {unknown} local Valeur de ce PC (undefined : supprimée ici)
 * @param {unknown} remote Valeur du service (undefined : supprimée là-bas)
 * @param {() => string} [newId]
 * @returns {{ value: unknown, extra: Array<{ key: string, value: unknown }> }}
 */
function resolveConflict(key, local, remote, newId = () => crypto.randomBytes(4).toString('hex')) {
  if (local === undefined) return { value: remote, extra: [] };
  if (remote === undefined) return { value: local, extra: [] };
  if (deepEqual(local, remote)) return { value: remote, extra: [] };
  if (key.startsWith('playlist:')) {
    const id = `${String(local.id || key.slice(9)).slice(0, 100)}_${newId()}`;
    const copy = { ...local, id, name: `${local.name || 'Playlist'} (other PC)` };
    return { value: remote, extra: [{ key: `playlist:${id}`, value: copy }] };
  }
  if (key === 'playlists') {
    const order = Array.isArray(remote) ? [...remote] : [];
    for (const id of Array.isArray(local) ? local : []) if (!order.includes(id)) order.push(id);
    return { value: order, extra: [] };
  }
  if (key === 'tracks') {
    const merged = {};
    for (const map of ['trackQuality', 'trackLoudness', 'bridges'])
      merged[map] = { ...((local && local[map]) || {}), ...((remote && remote[map]) || {}) };
    return { value: merged, extra: [] };
  }
  return { value: remote, extra: [] };
}

module.exports = {
  SYNCED_GUILD_KEYS,
  toPortable,
  toLocal,
  isElsewhereFile,
  hashOf,
  buildItems,
  keyRank,
  applyItem,
  resolveConflict,
};
