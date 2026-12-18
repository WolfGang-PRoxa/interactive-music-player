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

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import * as dataDirs from '../utils/dataDirs';
import type database from '../database/Database';
import type { GuildSettings, Playlist } from '../types/data';

type GuildDatabase = typeof database;

/** Les dossiers des fichiers de ce PC (voir dataDirs). */
export type FileDirs = Record<'uploads' | 'downloads' | 'cache', string>;

/** Un élément de ce PC, prêt à partir. */
export interface LocalItem {
  value: unknown;
  json: string;
  hash: string;
}

/** Ce que la base de données donne à synchroniser (Database.getSyncSource). */
export type SyncSource = Partial<ReturnType<GuildDatabase['getSyncSource']>>;

/** Ce que applyItem demande à la base de données. */
export type SyncTarget = Pick<
  GuildDatabase,
  | 'removeSyncedPlaylist'
  | 'setSyncedPlaylist'
  | 'setSyncedPlaylistOrder'
  | 'setSyncedTrackData'
  | 'setSyncedGuildSettings'
>;

type JsonObject = Record<string, unknown>;

/** Réglages d'un serveur qui suivent d'un PC à l'autre ; les autres restent propres à l'installation. */
const SYNCED_GUILD_KEYS: Array<keyof GuildSettings> = [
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
const FILE_FOLDERS: ReadonlyArray<keyof FileDirs> = ['uploads', 'downloads', 'cache'];

function currentDirs(env?: NodeJS.ProcessEnv): FileDirs {
  return { uploads: dataDirs.uploadsDir(env), downloads: dataDirs.downloadsDir(env), cache: dataDirs.cacheDir(env) };
}

const samePath = (a: string, b: string) =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

/** `imp-file:uploads/nom.mp3` pour un fichier du dossier actuel des fichiers ; la valeur telle quelle sinon. */
function portableString(value: string, dirs: FileDirs): string {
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
function localString(value: string, dirs: FileDirs): string {
  if (typeof value !== 'string' || !value.startsWith(FILE_PREFIX)) return value;
  const m = value.slice(FILE_PREFIX.length).match(/^(uploads|downloads|cache)\/([^/\\]+)$/);
  if (!m || m[2] === '.' || m[2] === '..') return value;
  return path.join(dirs[m[1] as keyof FileDirs], m[2]);
}

/** Copie profonde d'une donnée JSON où chaque chaîne (valeur ou clé) passe par `convert`. */
function mapStrings(value: unknown, convert: (s: string) => string): unknown {
  if (typeof value === 'string') return convert(value);
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, convert));
  if (value && typeof value === 'object') {
    const out: JsonObject = {};
    for (const [k, v] of Object.entries(value)) out[convert(k)] = mapStrings(v, convert);
    return out;
  }
  return value;
}

const toPortable = (value: unknown, dirs: FileDirs = currentDirs()) =>
  mapStrings(value, (s) => portableString(s, dirs));
const toLocal = (value: unknown, dirs: FileDirs = currentDirs()) => mapStrings(value, (s) => localString(s, dirs));

/** Une piste importée dont le fichier n'est pas sur ce PC (reçue d'un autre PC, ou effacée). */
function isElsewhereFile(
  track: { url?: unknown } | null | undefined,
  exists: (file: string) => boolean = fs.existsSync,
) {
  if (!track || typeof track.url !== 'string' || !path.isAbsolute(track.url)) return false;
  const folder = path.basename(path.dirname(track.url));
  return (FILE_FOLDERS as readonly string[]).includes(folder) && !exists(track.url);
}

const hashOf = (json: string) => crypto.createHash('sha256').update(json, 'utf8').digest('hex');

/** Les éléments de ce PC : Map clé → { value, json, hash }, valeur sous forme portable. */
function buildItems(source: SyncSource, dirs: FileDirs = currentDirs()): Map<string, LocalItem> {
  const items = new Map<string, LocalItem>();
  const put = (key: string, value: unknown) => {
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
  if (Object.values(tracks as JsonObject).some((map) => Object.keys(map as JsonObject).length > 0))
    put('tracks', tracks);
  for (const [guildId, settings] of source.guilds || []) {
    if (!/^\d{1,25}$/.test(String(guildId))) continue;
    const values: JsonObject = {};
    for (const k of SYNCED_GUILD_KEYS) if (settings[k] !== undefined) values[k] = settings[k];
    put(`guild:${guildId}`, values);
  }
  return items;
}

/** Ordre d'application : les playlists avant leur ordre, le reste ensuite. */
function keyRank(key: string) {
  if (key.startsWith('playlist:')) return 0;
  if (key === 'playlists') return 1;
  if (key === 'tracks') return 2;
  return 3;
}

/**
 * Pose sur ce PC la valeur d'un élément reçu (undefined : supprimé sur un autre PC).
 * @param database Voir Database.ts (setSyncedPlaylist…)
 */
function applyItem(database: SyncTarget, key: string, value: unknown, dirs: FileDirs = currentDirs()) {
  if (key.startsWith('playlist:')) {
    const id = key.slice('playlist:'.length);
    if (value === undefined) return database.removeSyncedPlaylist(id);
    if (!value || typeof value !== 'object') return;
    return database.setSyncedPlaylist({ ...(toLocal(value, dirs) as Playlist), id });
  }
  if (key === 'playlists') return Array.isArray(value) ? database.setSyncedPlaylistOrder(value) : undefined;
  if (key === 'tracks')
    return value
      ? database.setSyncedTrackData(toLocal(value, dirs) as Parameters<SyncTarget['setSyncedTrackData']>[0])
      : undefined;
  const guild = key.match(/^guild:(\d{1,25})$/);
  if (guild && value && typeof value === 'object') {
    const received = value as JsonObject;
    const values: JsonObject = {};
    for (const k of SYNCED_GUILD_KEYS) if (received[k] !== undefined) values[k] = received[k];
    return database.setSyncedGuildSettings(guild[1], values);
  }
}

const deepEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Un élément changé des deux côtés depuis la dernière synchronisation.
 *
 * Rien n'est perdu : pour une playlist, la version du service gagne et celle
 * de ce PC est gardée à côté, sous un nouvel identifiant, avec « (other PC) »
 * après son nom ; une modification l'emporte sur une suppression. Les autres
 * éléments se fusionnent (ordre, réglages par piste) ou suivent le service
 * (réglages d'un serveur).
 *
 * @param local Valeur de ce PC (undefined : supprimée ici)
 * @param remote Valeur du service (undefined : supprimée là-bas)
 */
function resolveConflict(
  key: string,
  local: unknown,
  remote: unknown,
  newId: () => string = () => crypto.randomBytes(4).toString('hex'),
): { value: unknown; extra: Array<{ key: string; value: unknown }> } {
  if (local === undefined) return { value: remote, extra: [] };
  if (remote === undefined) return { value: local, extra: [] };
  if (deepEqual(local, remote)) return { value: remote, extra: [] };
  if (key.startsWith('playlist:')) {
    const mine = local as JsonObject;
    const id = `${String(mine.id || key.slice(9)).slice(0, 100)}_${newId()}`;
    const copy = { ...mine, id, name: `${mine.name || 'Playlist'} (other PC)` };
    return { value: remote, extra: [{ key: `playlist:${id}`, value: copy }] };
  }
  if (key === 'playlists') {
    const order = Array.isArray(remote) ? [...remote] : [];
    for (const id of Array.isArray(local) ? local : []) if (!order.includes(id)) order.push(id);
    return { value: order, extra: [] };
  }
  if (key === 'tracks') {
    const mine = local as JsonObject | null;
    const theirs = remote as JsonObject | null;
    const merged: JsonObject = {};
    for (const map of ['trackQuality', 'trackLoudness', 'bridges'])
      merged[map] = {
        ...((mine && (mine[map] as JsonObject)) || {}),
        ...((theirs && (theirs[map] as JsonObject)) || {}),
      };
    return { value: merged, extra: [] };
  }
  return { value: remote, extra: [] };
}

export {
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
