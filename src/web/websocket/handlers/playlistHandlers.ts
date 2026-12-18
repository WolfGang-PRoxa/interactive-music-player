/**
 * Playlists globales : création, édition, source de lecture active.
 *
 * Chaque handler reçoit le contexte assemblé par wsHandler :
 * { ws, data, webServer, player, queue, currentGuildId, dispatch }.
 */
import database from '../../../database/Database';
import playbackStateManager from '../../../database/PlaybackStateManager';
import { searchLocalAwareTrack } from '../handlerUtils';
import { readSetAsideQueue, writeSetAsideQueue } from '../../../utils/setAsideQueue';
import { arePathsOrUrlsEqual } from '../../../utils/paths';
import * as channelQueue from '../../../audio/channelQueue';
import * as transitions from '../../../audio/transitions';
import log from '../../../utils/logger';
import type { HandlerContext } from '../../../types/web';
import type { StoredTrack, TrackInit, TransitionMarker } from '../../../types/data';

/** Ce qui joue ou attend : une piste du lecteur ou une entrée rangée. */
type QueuedTrack = {
  title: string;
  author?: string;
  duration?: string;
  thumbnail?: string | null;
  url: string | null;
  queryType?: string | null;
  extractor?: { identifier: string } | null;
  extractorName?: string | null;
};

function handleReorderPlaylists(ctx: HandlerContext) {
  const { data, webServer, player, currentGuildId } = ctx;

  const { fromIndex, toIndex, playlistOrder } = data;
  database.reorderPlaylists(fromIndex, toIndex, playlistOrder);
  webServer.broadcastState(currentGuildId);
  try {
    playbackStateManager.saveState(player);
  } catch (e) {}
}

function handleCreatePlaylist(ctx: HandlerContext) {
  const { data, webServer, currentGuildId } = ctx;

  const { name } = data;
  database.createPlaylist(currentGuildId, name);
  webServer.broadcastState(currentGuildId);
}

function handleRenamePlaylist(ctx: HandlerContext) {
  const { data, webServer, currentGuildId } = ctx;

  const { playlistId, name } = data;
  database.renamePlaylist(currentGuildId, playlistId, name);
  webServer.broadcastState(currentGuildId);
}

function handleDeletePlaylist(ctx: HandlerContext) {
  const { data, webServer, currentGuildId } = ctx;

  const { playlistId } = data;
  database.deletePlaylist(currentGuildId, playlistId);
  webServer.broadcastState(currentGuildId);
}

async function handleAddPlaylistTrack(ctx: HandlerContext) {
  const { data, webServer, player, currentGuildId } = ctx;

  const { url, defaultPlaylistName } = data;
  let { playlistId } = data;
  if (!url) return;
  const playlists = database.getGlobalPlaylists();
  if (!playlistId || !playlists.find((p) => p.id === playlistId)) {
    if (playlists.length > 0) {
      playlistId = playlists[0].id;
    } else {
      const nameToUse = defaultPlaylistName || 'Ma Playlist';
      const newPl = database.createPlaylist(currentGuildId, nameToUse);
      playlistId = newPl.id;
    }
  }

  try {
    const searchResult = await searchLocalAwareTrack(player, url);
    if (searchResult.tracks.length > 0) {
      const track = searchResult.tracks[0];
      database.addTrackToPlaylist(currentGuildId, playlistId, {
        title: track.title,
        author: track.author || 'Inconnu',
        duration: track.duration || '0:00',
        durationMS: track.durationMS || 0,
        thumbnail: track.thumbnail || null,
        url: track.url,
        queryType: track.queryType || 'youtube',
      });

      const currentSettings = database.getSettings(currentGuildId);
      if (currentSettings.activePlaybackSource === playlistId) {
        await webServer._syncPlaylistToPlayer(currentGuildId, playlistId, currentSettings.playlistCurrentIndex);
      }
      webServer.broadcastState(currentGuildId);
    } else {
      webServer._sendError({
        key: 'error_track_not_found',
        text: `Impossible de trouver le morceau : ${url}`,
        vars: { query: url },
      });
    }
  } catch (err) {
    log.error('[WebServer] addPlaylistTrack error:', (err as Error).message);
  }
}

async function handleAddTrackToPlaylist(ctx: HandlerContext) {
  const { data, webServer, currentGuildId } = ctx;

  const { track, targetIndex, defaultPlaylistName } = data;
  let { playlistId } = data;
  if (!track) return;

  const playlists = database.getGlobalPlaylists();
  if (!playlistId || !playlists.find((p) => p.id === playlistId)) {
    if (playlists.length > 0) {
      playlistId = playlists[0].id;
    } else {
      const nameToUse = defaultPlaylistName || 'Ma Playlist';
      const newPl = database.createPlaylist(currentGuildId, nameToUse);
      playlistId = newPl.id;
    }
  }

  database.addTrackToPlaylist(currentGuildId, playlistId, track, targetIndex);

  const settings = database.getSettings(currentGuildId);
  if (settings.activePlaybackSource === playlistId) {
    let currentIndex = settings.playlistCurrentIndex || 0;
    if (typeof targetIndex === 'number' && targetIndex <= currentIndex) {
      currentIndex++;
      database.updateSettings(currentGuildId, { playlistCurrentIndex: currentIndex });
    }
    await webServer._syncPlaylistToPlayer(currentGuildId, playlistId, currentIndex);
  }
  webServer.broadcastState(currentGuildId);
}

async function handleRemoveTrackFromPlaylist(ctx: HandlerContext) {
  const { data, webServer, currentGuildId } = ctx;

  const { playlistId, index } = data;
  database.removeTrackFromPlaylist(currentGuildId, playlistId, index);

  const settings = database.getSettings(currentGuildId);
  if (settings.activePlaybackSource === playlistId) {
    let currentIndex = settings.playlistCurrentIndex || 0;
    if (index <= currentIndex && currentIndex > 0) {
      currentIndex--;
      database.updateSettings(currentGuildId, { playlistCurrentIndex: currentIndex });
    }
    await webServer._syncPlaylistToPlayer(currentGuildId, playlistId, currentIndex);
  }
  webServer.broadcastState(currentGuildId);
}

async function handleMovePlaylistTrack(ctx: HandlerContext) {
  const { data, webServer, currentGuildId } = ctx;

  const { playlistId, fromIndex, toIndex } = data;
  database.movePlaylistTrack(currentGuildId, playlistId, fromIndex, toIndex);

  const settings = database.getSettings(currentGuildId);
  if (settings.activePlaybackSource === playlistId) {
    let currentIndex = settings.playlistCurrentIndex || 0;
    if (currentIndex === fromIndex) {
      currentIndex = toIndex;
    } else if (fromIndex < currentIndex && toIndex >= currentIndex) {
      currentIndex--;
    } else if (fromIndex > currentIndex && toIndex <= currentIndex) {
      currentIndex++;
    }
    database.updateSettings(currentGuildId, { playlistCurrentIndex: currentIndex });
    await webServer._syncPlaylistToPlayer(currentGuildId, playlistId, currentIndex);
  }
  webServer.broadcastState(currentGuildId);
}

/**
 * Pose un aiguillage, avant ou après une ligne — dans une playlist ou dans la
 * file d'attente.
 *
 * Les deux se rangent désormais pareil : une playlist dans le stockage global,
 * la file dans celui de son salon vocal. C'est ce rangement, et lui seul, qui
 * permet à un aiguillage de désigner une position — le lecteur, lui, ne connaît
 * jamais que la tête de liste.
 *
 * @param ctx
 */
async function handleInsertTransition(ctx: HandlerContext) {
  const { data, webServer, currentGuildId } = ctx;
  const { container, index, target } = data || {};

  if (!container || !target || typeof index !== 'number') return;
  if (container === target) return; // un aiguillage sur place ne mène nulle part

  const versPlaylist = String(container).startsWith('playlist_');
  if (!versPlaylist && container !== 'queue') return;

  // Une destination qui n'existe pas : la poser mènerait à un aiguillage
  // qu'on ne pourrait que consommer sans effet, le jour où on l'atteindrait.
  if (target !== 'queue' && !(database.getGlobalPlaylists() || []).some((p) => p.id === target)) {
    return;
  }

  const settings = database.getSettings(currentGuildId);

  if (!versPlaylist) {
    const liste = channelQueue.read(settings);
    const at = Math.max(0, Math.min(index, liste.length));
    liste.splice(at, 0, transitions.create(target));
    channelQueue.write(currentGuildId, liste, settings);

    /*
     * Le lecteur porte peut-être des titres qui suivent désormais un
     * aiguillage : il faut les lui reprendre, sans quoi il les jouerait
     * par-dessus la bascule. `loadChannelQueue` le renourrit depuis le
     * rangement, c'est-à-dire jusqu'au premier aiguillage — et pas au-delà.
     */
    webServer.loadChannelQueue(currentGuildId);
    webServer.broadcastState(currentGuildId);
    return;
  }

  if (!database.insertPlaylistTransition(container, index, target)) return;

  // La playlist qui joue vient de changer sous le lecteur : il a reçu ses
  // titres jusqu'à l'ancien premier aiguillage, et il en existe peut-être un
  // plus tôt désormais. On la lui redonne, sans le couper — `forceRestart`
  // resterait faux, la piste en cours étant la même.
  if (settings.activePlaybackSource === container) {
    await webServer._syncPlaylistToPlayer(currentGuildId, container, settings.playlistCurrentIndex || 0);
  }

  webServer.broadcastState(currentGuildId);
}

/**
 * Change la destination d'un aiguillage déjà posé.
 *
 * Rien à redonner au lecteur : la destination ne déplace pas l'aiguillage, et
 * ce qu'il a reçu — la liste jusqu'à lui — n'a donc pas bougé d'un titre.
 *
 * @param ctx
 */
function handleSetTransitionTarget(ctx: HandlerContext) {
  const { data, webServer, currentGuildId } = ctx;
  const { container, id, target } = data || {};

  if (!container || !id || !target) return;
  if (container === target) return; // un aiguillage sur place ne mène nulle part

  // Une destination qui n'existe pas : l'inscrire ne mènerait qu'à un
  // aiguillage consommé sans effet, le jour où on l'atteindrait.
  if (target !== 'queue' && !(database.getGlobalPlaylists() || []).some((p) => p.id === target)) {
    return;
  }

  if (container === 'queue') {
    const settings = database.getSettings(currentGuildId);
    const liste = channelQueue.read(settings);
    const marker = liste.find((t) => t && (t as TransitionMarker).id === id && transitions.isTransition(t)) as
      TransitionMarker | undefined;
    if (!marker) return;

    marker.target = target;
    channelQueue.write(currentGuildId, liste, settings);
  } else if (!database.setPlaylistTransitionTarget(container, id, target)) {
    return;
  }

  webServer.broadcastState(currentGuildId);
}

/**
 * Aussi appelé hors d'un message, par WebServer.applyPlaybackSource : sans
 * socket ni relais, d'où ce contexte réduit.
 */
async function handleSetActivePlaybackSource(
  ctx: Pick<HandlerContext, 'data' | 'webServer' | 'player' | 'queue' | 'currentGuildId'>,
) {
  const { data, webServer, player, currentGuildId } = ctx;
  const queue = ctx.queue;

  const { source, index } = data;

  /*
   * Position déjà atteinte dans le premier titre de la nouvelle source.
   *
   * Nulle quand un utilisateur bascule depuis le tableau de bord — il
   * demande un début. Non nulle quand un aiguillage a déclenché la
   * bascule pendant un enchaînement mix : le navigateur joue déjà ce
   * titre depuis plusieurs secondes, et lui répondre zéro le ferait
   * repartir du début sous l'oreille de l'auditeur.
   */
  const startProgressMs = Number(data.startProgressMs) || 0;
  const settings = database.getSettings(currentGuildId);
  const oldSource = settings.activePlaybackSource || 'queue';
  const targetIndex = typeof index === 'number' ? index : 0;

  if (source === oldSource && typeof index !== 'number') return;

  const isPersonal = settings.broadcastMode === 'personal';

  const toData = (t: QueuedTrack | null): StoredTrack | null => {
    if (!t) return null;
    return {
      title: t.title,
      author: t.author || 'Inconnu',
      duration: t.duration || '0:00',
      thumbnail: t.thumbnail || null,
      url: t.url,
      queryType: t.queryType || 'youtube',
      extractorName: t.extractor?.identifier || t.extractorName || null,
    };
  };
  const currentTrackOf = () => (isPersonal ? queue?.virtualCurrentTrack : queue?.currentTrack) || null;

  // Relevée avant la bascule : c'est en comparant après coup qu'on saura
  // si la nouvelle source a réellement pris la main.
  const trackBefore = currentTrackOf();

  /*
   * Rien n'est rangé ici, et c'est un changement.
   *
   * Ce bloc recopiait la file du lecteur dans les réglages avant qu'une
   * playlist ne lui prenne la place. Elle y est désormais rangée en
   * permanence, salon par salon, et remise à jour à chaque diffusion
   * d'état — donc après chaque geste qui la touche. À cet instant, le
   * rangement dit déjà exactement ce qu'il faut.
   *
   * Le réécrire depuis le lecteur ne pourrait que perdre : celui-ci ne
   * reçoit rien au-delà du premier aiguillage, et il est même tout à fait
   * vide quand c'est un aiguillage de la file qui provoque cette
   * bascule — ce qui effaçait les titres placés après lui.
   *
   * La piste en cours n'entre pas non plus dans ce rangement, et n'y
   * entrait pas davantage avant : elle poursuit sa lecture par-dessus le
   * changement de source, et l'y ranger la ferait apparaître deux fois.
   * Elle n'y rejoindra sa place que si la nouvelle source l'interrompt
   * (voir plus bas).
   */

  database.updateSettings(currentGuildId, {
    activePlaybackSource: source,
    playlistCurrentIndex: targetIndex,
  });

  if (source === 'queue') {
    // Retour à la file : son premier titre redevient la piste courante,
    // dans les deux modes.
    const setAside = readSetAsideQueue(settings);

    if (isPersonal) {
      if (queue && setAside.length > 0) {
        const [first, ...rest] = setAside;
        queue.virtualCurrentTrack = first;
        queue.virtualTracks = rest;
        queue.virtualProgressMs = startProgressMs;
        queue.virtualIsPlaying = true;
        queue.virtualIsPaused = false;
        queue.virtualLastUpdated = Date.now();
      }
    } else if (queue) {
      queue.tracks.clear();
      if (setAside.length > 0) {
        const { Track } = require('discord-player') as typeof import('discord-player');
        const tracksToRestore = setAside.map((tData) => {
          const track = new Track(player, tData as unknown as TrackInit);
          const extractorName = (tData as StoredTrack).extractorName;
          if (extractorName) {
            track.extractor = player.extractors.store.get(extractorName) || null;
          }
          return track;
        });
        queue.addTrack(tracksToRestore);
      }
    }
  } else {
    await webServer._syncPlaylistToPlayer(currentGuildId, source, targetIndex, true, startProgressMs);

    // La playlist n'interrompt pas toujours ce qui joue : le lecteur
    // range le titre demandé derrière le morceau en cours plutôt que de
    // le couper. Quand elle prend malgré tout la main, la piste qu'elle
    // a interrompue ouvre la file mise de côté — c'est là qu'on la
    // retrouvera au retour, et à cet endroit seulement.
    const trackAfter = currentTrackOf();
    const interrupted = trackBefore && (!trackAfter || !arePathsOrUrlsEqual(trackBefore.url, trackAfter.url));

    if (interrupted) {
      const settings = database.getSettings(currentGuildId);
      // `interrupted` garantit une piste avant la bascule, donc une entrée.
      writeSetAsideQueue(currentGuildId, [toData(trackBefore)!, ...readSetAsideQueue(settings)], settings);
    }
  }

  webServer.broadcastState(currentGuildId);
  playbackStateManager.saveState(player);
}

export {
  handleReorderPlaylists,
  handleCreatePlaylist,
  handleRenamePlaylist,
  handleDeletePlaylist,
  handleAddPlaylistTrack,
  handleAddTrackToPlaylist,
  handleRemoveTrackFromPlaylist,
  handleMovePlaylistTrack,
  handleInsertTransition,
  handleSetTransitionTarget,
  handleSetActivePlaybackSource,
};
