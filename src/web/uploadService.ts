/**
 * uploadService — Traitement d'un fichier reçu via POST /api/upload.
 *
 * Appelé par la route HTTP, et non par le routeur WebSocket : ce module vit
 * donc hors de websocket/handlers/. Extrait de l'ancien playbackHandlers.ts.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import database from '../database/Database';
import { switchToQueueSourceIfNeeded, addToSetAsideQueue } from './websocket/handlerUtils';
import { formatMs } from '../utils/duration';
import log from '../utils/logger';
import { settleIncoming } from './chunkedUpload';
import * as dataDirs from '../utils/dataDirs';
import type { GuildQueue, Player } from 'discord-player';
import type { VoiceBasedChannel } from 'discord.js';
import type { WebServer } from '../types/web';

/** Une erreur qui dit quel statut HTTP rendre. */
type HttpError = Error & { statusCode?: number };

const UPLOADS_DIR = dataDirs.uploadsDir();

/** Préfixe des transferts en cours, avant nommage définitif. */
const INCOMING_PREFIX = '.incoming-';

/**
 * Supprime les transferts interrompus laissés par un arrêt brutal.
 * @returns Nombre de fichiers supprimés
 */
function cleanIncomingUploads(): number {
  let removed = 0;
  try {
    for (const name of fs.readdirSync(UPLOADS_DIR)) {
      if (!name.startsWith(INCOMING_PREFIX)) continue;
      try {
        fs.unlinkSync(path.join(UPLOADS_DIR, name));
        removed++;
      } catch (e) {}
    }
  } catch (e) {
    // Dossier absent : rien à nettoyer
  }
  if (removed > 0) {
    log.info(`[Upload] ${removed} interrupted transfer(s) deleted.`);
  }
  return removed;
}

/**
 * Reçoit le corps d'une requête d'upload et le range dans data/uploads.
 *
 * Deux garanties, absentes de l'implémentation précédente :
 *   - le fichier ne prend son nom définitif qu'une fois complet, si bien qu'un
 *     transfert interrompu ne laisse pas de média tronqué dans la bibliothèque ;
 *   - le nom dérive de l'empreinte du contenu, donc réimporter un fichier déjà
 *     présent réutilise l'existant au lieu d'en accumuler une copie de plus.
 *
 * @param req
 * @param options
 */
function receiveUpload(
  req: import('http').IncomingMessage,
  { name, maxBytes }: { name: string; maxBytes: number },
): Promise<{ filePath: string; deduplicated: boolean; bytes: number }> {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });

    const tmpPath = path.join(
      UPLOADS_DIR,
      `${INCOMING_PREFIX}${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    );
    const writeStream = fs.createWriteStream(tmpPath);
    const hash = crypto.createHash('sha256');

    let received = 0;
    let settled = false;

    const fail = (message: string, statusCode: number) => {
      if (settled) return;
      settled = true;
      req.unpipe(writeStream);
      writeStream.destroy();
      fs.promises.unlink(tmpPath).catch(() => {});
      const err: HttpError = new Error(message);
      err.statusCode = statusCode;
      reject(err);
    };

    // Le listener 'data' et le pipe sont attachés dans le même tour de boucle :
    // aucun morceau ne peut être émis entre les deux.
    req.on('data', (chunk) => {
      received += chunk.length;
      hash.update(chunk);
      if (received > maxBytes) {
        fail(`Fichier trop volumineux (max ${Math.round(maxBytes / 1024 / 1024)} Mo)`, 413);
        req.destroy();
      }
    });
    req.on('aborted', () => fail('Transfert interrompu par le client', 400));
    req.on('error', (err) => fail(err.message, 400));
    writeStream.on('error', (err) => fail(err.message, 500));

    writeStream.on('finish', () => {
      if (settled) return;
      settled = true;

      if (received === 0) {
        fs.promises.unlink(tmpPath).catch(() => {});
        const err: HttpError = new Error('Empty file');
        err.statusCode = 400;
        return reject(err);
      }

      try {
        resolve(
          settleIncoming(tmpPath, {
            dir: UPLOADS_DIR,
            name,
            digest: hash.digest('hex'),
            bytes: received,
          }),
        );
      } catch (err) {
        fs.promises.unlink(tmpPath).catch(() => {});
        (err as HttpError).statusCode = 500;
        reject(err);
      }
    });

    req.pipe(writeStream);
  });
}

/**
 * Lit la durée réelle d'un média via ffmpeg, quand les métadonnées manquent.
 * @param filePath
 * @returns Durée en ms, 0 si indéterminable
 */
async function getMediaDuration(filePath: string): Promise<number> {
  const fs = require('fs') as typeof import('fs');
  const cp = require('child_process') as typeof import('child_process');
  const ffmpegPath = require('ffmpeg-static') as string;

  return new Promise((resolve) => {
    if (!ffmpegPath || !filePath || !fs.existsSync(filePath)) return resolve(0);

    const proc = cp.spawn(ffmpegPath, ['-i', filePath], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('close', () => {
      const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
      if (match) {
        const hours = parseInt(match[1], 10);
        const minutes = parseInt(match[2], 10);
        const seconds = parseFloat(match[3]);
        const totalMs = Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
        return resolve(totalMs);
      }
      resolve(0);
    });
    proc.on('error', () => resolve(0));
  });
}

async function ensureTrackDuration<T extends { url?: string | null; duration?: string; durationMS?: number }>(
  track: T,
  filePath?: string | null,
): Promise<T> {
  if (!track) return track;
  const fs = require('fs') as typeof import('fs');
  const targetPath = filePath || track.url;
  if (targetPath && fs.existsSync(targetPath)) {
    if (!track.durationMS || track.durationMS === 0 || track.duration === '0:00' || track.duration === '00:00') {
      const realDurationMs = await getMediaDuration(targetPath);
      if (realDurationMs > 0) {
        track.durationMS = realDurationMs;
        track.duration = formatMs(realDurationMs);
      }
    }
  }
  return track;
}

/**
 * Intègre un fichier uploadé : ajout à une playlist, à la file, ou lecture
 * immédiate selon `target`.
 */
async function processUploadedFile(
  filePath: string,
  fileName: string,
  playlistId: string | undefined,
  currentGuildId: string,
  selectedVoiceChannelId: string | null | undefined,
  webServer: WebServer,
  player: Player,
  queue: GuildQueue | null,
  target: string = 'queue',
  defaultPlaylistName: string = 'Ma Playlist',
) {
  const settings = database.getSettings(currentGuildId);
  const isPersonal = settings.broadcastMode === 'personal';

  const guild = webServer.client!.guilds.cache.get(currentGuildId);
  if (!guild) return;

  let voiceChannel: VoiceBasedChannel | null | undefined = null;
  if (!isPersonal && !playlistId) {
    if (selectedVoiceChannelId) {
      voiceChannel = guild.channels.cache.get(selectedVoiceChannelId) as VoiceBasedChannel | undefined;
    }
    if (!voiceChannel) {
      voiceChannel = webServer._findActiveVoiceChannel(guild);
    }
    if (!voiceChannel) {
      webServer._sendError({
        key: 'error_join_voice_first',
        text: 'Vous devez rejoindre un salon vocal pour lancer de la musique.',
      });
      return;
    }
  }

  const { QueryType } = require('discord-player') as typeof import('discord-player');

  if (target === 'playlist' || playlistId) {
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

    const searchResult = await player.search(filePath, { searchEngine: QueryType.FILE });
    const track = searchResult.tracks[0];
    if (track) {
      await ensureTrackDuration(track, filePath);
      database.addTrackToPlaylist(currentGuildId, playlistId, {
        title: fileName,
        author: track.author || 'Inconnu',
        duration: track.duration || '0:00',
        durationMS: track.durationMS || 0,
        thumbnail: track.thumbnail || null,
        url: track.url,
        queryType: track.queryType || 'file',
      });

      const currentSettings = database.getSettings(currentGuildId);
      if (currentSettings.activePlaybackSource === playlistId) {
        await webServer._syncPlaylistToPlayer(currentGuildId, playlistId, currentSettings.playlistCurrentIndex);
      }
      webServer.broadcastState(currentGuildId);
    } else {
      webServer._sendError({
        key: 'error_file_unreadable',
        text: `Impossible de lire le fichier : ${fileName}`,
        vars: { file: fileName },
      });
    }
  } else {
    if (!queue) {
      // `nodeOptions` n'est pas une option de `player.queues.create` (elle
      // n'existe que pour `player.play`) : ces réglages sont ignorés, la file
      // prend ceux par défaut de discord-player. Gardé tel quel : la
      // conversion en TypeScript ne change aucun comportement.
      queue = player.queues.create(guild, {
        // @ts-expect-error -- voir ci-dessus
        nodeOptions: {
          metadata: { channel: null },
          selfDeaf: false,
          volume: settings.baseVolume,
        },
      });
    }

    // « Jouer maintenant » demande explicitement d'écouter autre chose : la
    // source de lecture bascule sur la file. Un simple ajout à la file, lui,
    // laisse la playlist en cours poursuivre — la piste sera rangée dans la
    // file mise de côté (cf. `ajouterALaFileEnAttente`).
    if (target === 'play') {
      switchToQueueSourceIfNeeded(currentGuildId, queue, settings);
    }

    if (isPersonal) {
      const searchResult = await player.search(filePath, { searchEngine: QueryType.FILE });
      if (searchResult.tracks.length > 0) {
        const trk = searchResult.tracks[0];
        trk.title = fileName;
        await ensureTrackDuration(trk, filePath);

        if (target === 'play') {
          if (queue.virtualCurrentTrack) {
            // En tête : la piste la plus récente d'abord.
            queue.virtualHistory.unshift(queue.virtualCurrentTrack);
          }
          queue.virtualCurrentTrack = {
            title: trk.title,
            author: trk.author || 'Inconnu',
            duration: trk.duration || '0:00',
            durationMS: trk.durationMS || 0,
            thumbnail: trk.thumbnail || null,
            url: trk.url,
            queryType: trk.queryType || 'file',
          };
          queue.virtualIsPlaying = true;
          queue.virtualIsPaused = false;
          queue.virtualProgressMs = 0;
          queue.virtualLastUpdated = Date.now();
          webServer.broadcastState(currentGuildId);
        } else {
          if (!addToSetAsideQueue(currentGuildId, settings, trk)) {
            await webServer._addVirtualTracks(currentGuildId, searchResult.tracks, false);
          }
          webServer.broadcastState(currentGuildId);
        }
      }
    } else {
      const searchResult = await player.search(filePath, { searchEngine: QueryType.FILE });
      const track = searchResult.tracks[0];
      if (track) {
        track.title = fileName;
        await ensureTrackDuration(track, filePath);
        if (target !== 'play' && addToSetAsideQueue(currentGuildId, settings, track)) {
          webServer.broadcastState(currentGuildId);
          return;
        }
        const presenceManager = (require('../audio/PresenceManager') as typeof import('../audio/PresenceManager'))
          .default;
        if (!(await presenceManager.connectIfInhabited(queue, voiceChannel))) {
          // Salon désert : la piste attend dans la file, que le bot
          // lancera en arrivant.
          if (target === 'play') queue.insertTrack(track, 0);
          else queue.addTrack(track);
          webServer.broadcastState(currentGuildId);
          return;
        }
        if (target === 'play' && queue.currentTrack) {
          queue.insertTrack(track, 0);
          await queue.node.skip();
        } else {
          await queue.play(track, {
            nodeOptions: {
              metadata: { channel: null },
              selfDeaf: false,
              leaveOnEmpty: false,
              leaveOnEmptyCooldown: 30000,
              leaveOnEnd: false,
              leaveOnEndCooldown: 60000,
              volume: settings.baseVolume,
            },
          });
        }
        webServer.broadcastState(currentGuildId);
      } else {
        webServer._sendError({
          key: 'error_file_unreadable',
          text: `Impossible de lire le fichier : ${fileName}`,
          vars: { file: fileName },
        });
      }
    }
  }
}

export { receiveUpload, cleanIncomingUploads, processUploadedFile, getMediaDuration, ensureTrackDuration };
