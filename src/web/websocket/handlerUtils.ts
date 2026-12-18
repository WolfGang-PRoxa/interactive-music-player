/**
 * handlerUtils — Fonctions partagées par les handlers WebSocket.
 *
 * Ne contient que ce qui est propre aux handlers ; les utilitaires génériques
 * (comparaison de chemins, durées) vivent dans src/utils/.
 */

import database from '../../database/Database';
import { getCleanFilename } from '../../utils/paths';
import { readSetAsideQueue, writeSetAsideQueue } from '../../utils/setAsideQueue';
import log from '../../utils/logger';
import { ytdlp } from '../../utils/youtubeNetwork';
import type { GuildQueue, Player, Track } from 'discord-player';
import type { PreloadTrack } from '../../audio/PreloadManager';
import type { YtEntry } from '../../audio/videoSource';
import type { GuildSettings, SavedTrack, StoredTrack, TrackInit } from '../../types/data';

/**
 * Recherche une piste en distinguant fichiers locaux et sources distantes,
 * avec repli youtube-dl pour YouTube Music et les albums non résolus.
 */
/** Ce que rend une recherche : celle de discord-player, ou le repli par yt-dlp. */
interface FoundTracks {
  tracks: Track[];
  playlist?: { title: string; tracks: Track[] } | null;
}

async function searchLocalAwareTrack(player: Player, url: string): Promise<FoundTracks> {
  const path = require('path') as typeof import('path');
  const fs = require('fs') as typeof import('fs');
  const { QueryType } = require('discord-player') as typeof import('discord-player');

  let isLocalFile = false;
  let queryTarget = url;
  try {
    if (typeof url === 'string' && url.includes('music.youtube.com')) {
      queryTarget = url.replace('music.youtube.com', 'www.youtube.com');
    } else {
      isLocalFile = fs.existsSync(path.resolve(url));
    }
  } catch (e) {
    // Pas un chemin local valide
  }

  let searchResult: FoundTracks = await player.search(queryTarget, {
    requestedBy: null as unknown as undefined,
    ...(isLocalFile ? { searchEngine: QueryType.FILE } : {}),
  });

  // Fallback pour YouTube Music & playlists d'albums (ex: OLAK5uy_...) non résolues par l'extracteur par défaut
  if (
    (!searchResult || !searchResult.tracks || searchResult.tracks.length === 0) &&
    typeof url === 'string' &&
    (url.includes('youtube') || url.includes('youtu.be'))
  ) {
    try {
      const info = (await ytdlp(
        url,
        { dumpSingleJson: true, noCheckCertificates: true, noWarnings: true, flatPlaylist: true },
        { windowsHide: true },
      )) as YtEntry;
      const entries = Array.isArray(info.entries) ? info.entries : info ? [info] : [];
      const resolvedTracks: Track[] = [];
      for (const entry of entries) {
        const videoUrl =
          entry.url || entry.webpage_url || (entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : null);
        if (videoUrl) {
          const sr = await player.search(videoUrl, { requestedBy: null as unknown as undefined });
          if (sr && sr.tracks && sr.tracks.length > 0) {
            resolvedTracks.push(sr.tracks[0]);
          }
        }
      }
      if (resolvedTracks.length > 0) {
        searchResult = {
          tracks: resolvedTracks,
          playlist:
            resolvedTracks.length > 1
              ? { title: info.title || 'Playlist YouTube Music', tracks: resolvedTracks }
              : null,
        };
      }
    } catch (e) {
      log.error('[YTM Fallback Error]:', (e as Error).message);
    }
  }

  // Restaurer le nom propre du fichier (sans le préfixe timestamp d'upload)
  if (isLocalFile && searchResult && searchResult.tracks && searchResult.tracks.length > 0) {
    searchResult.tracks[0].title = getCleanFilename(url);
  }

  return searchResult;
}

/**
 * Une playlist occupe-t-elle le lecteur ?
 *
 * Le lecteur n'a qu'une liste de pistes physique. Quand une playlist est la
 * source de lecture, c'est elle qui l'occupe, et la file d'attente de
 * l'utilisateur est mise de côté dans les réglages (voir
 * [setAsideQueue](../../utils/setAsideQueue.js)) — c'est d'ailleurs cette
 * sauvegarde que le tableau de bord affiche alors dans son panneau « file
 * d'attente ».
 *
 * @param settings
 */
function playlistIsSource(settings: GuildSettings): boolean {
  return !!settings.activePlaybackSource && settings.activePlaybackSource !== 'queue';
}

/**
 * Range des pistes dans la file d'attente pendant qu'une playlist joue.
 *
 * Ajouter à la file ne dit rien de ce qu'on veut écouter maintenant : la
 * playlist en cours poursuit sa lecture, et les pistes rejoignent la file mise
 * de côté, où l'utilisateur les retrouvera en y revenant. C'est la règle que
 * suivent déjà la suppression et le réordonnancement d'une piste de la file.
 *
 * @param currentGuildId
 * @param settings
 * @param tracks - Piste(s) résolue(s)
 * @returns true si les pistes ont été rangées — il n'y a alors rien
 *   à jouer, ni à ajouter au lecteur
 */
/** Une piste à mettre de côté : une piste du lecteur, ou une piste rangée. */
type IncomingTrack = PreloadTrack & { extractorName?: string | null };

function addToSetAsideQueue(
  currentGuildId: string,
  settings: GuildSettings,
  tracks: IncomingTrack | IncomingTrack[],
): boolean {
  if (!playlistIsSource(settings)) return false;

  const toStore = (Array.isArray(tracks) ? tracks : [tracks]).filter((t) => t && t.url);
  if (toStore.length === 0) return true;

  const toData = (t: IncomingTrack): StoredTrack => ({
    title: t.title as string,
    author: t.author || 'Inconnu',
    duration: t.duration || '0:00',
    durationMS: t.durationMS || 0,
    thumbnail: t.thumbnail || null,
    url: t.url as string,
    queryType: t.queryType || 'youtube',
    extractorName: t.extractor?.identifier || t.extractorName || null,
  });

  // Une seule liste, quel que soit le mode : rien n'y joue tant que la
  // playlist occupe le lecteur, et c'est au retour à la file que son premier
  // titre reprendra la lecture.
  const stored = readSetAsideQueue(settings);
  toStore.forEach((t) => stored.push(toData(t)));
  writeSetAsideQueue(currentGuildId, stored, settings);

  log.info(
    `[Queue] ${toStore.length} track(s) added to the pending queue; ` +
      'the playlist in progress stays the playback source.',
  );
  return true;
}

/**
 * Bascule la source de lecture sur la file d'attente et restaure la sauvegarde
 * correspondante lorsqu'une playlist était active.
 *
 * Réservé aux actions qui demandent explicitement d'écouter autre chose —
 * « Jouer maintenant ». Un simple ajout à la file ne doit pas y passer : voir
 * `ajouterALaFileEnAttente()`.
 */
function switchToQueueSourceIfNeeded(currentGuildId: string, queue: GuildQueue | null, settings: GuildSettings) {
  const oldSource = settings.activePlaybackSource || 'queue';
  if (oldSource !== 'queue') {
    const isPersonal = settings.broadcastMode === 'personal';

    database.updateSettings(currentGuildId, {
      activePlaybackSource: 'queue',
    });

    // La file mise de côté est une simple liste : c'est ici, au moment de
    // reprendre, que son premier titre redevient la piste courante.
    const setAside = readSetAsideQueue(settings);

    if (isPersonal) {
      if (queue && setAside.length > 0) {
        const [first, ...rest] = setAside;
        // La file mise de côté passe telle quelle, comme avant.
        queue.virtualCurrentTrack = first as SavedTrack;
        queue.virtualTracks = rest as SavedTrack[];
        queue.virtualProgressMs = 0;
        queue.virtualIsPlaying = true;
        queue.virtualIsPaused = false;
      }
    } else {
      if (queue && setAside.length > 0) {
        const { Track, useMainPlayer } = require('discord-player') as typeof import('discord-player');
        const player = useMainPlayer();
        queue.tracks.clear();
        const resolved = (setAside as StoredTrack[]).map((t) => {
          const track = new Track(player, {
            title: t.title,
            author: t.author || 'Inconnu',
            duration: t.duration || '0:00',
            thumbnail: t.thumbnail || null,
            url: t.url,
            queryType: t.queryType || 'youtube',
            raw: {},
          } as TrackInit);
          if (t.extractorName) {
            track.extractor = player.extractors.store.get(t.extractorName) || null;
          }
          return track;
        });
        queue.addTrack(resolved);
      }
    }
  }
}

export { searchLocalAwareTrack, playlistIsSource, addToSetAsideQueue, switchToQueueSourceIfNeeded };
