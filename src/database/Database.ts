/**
 * Database — Persistance des préférences guild via un fichier JSON local.
 * Remplaçant de SQLite pour éviter les erreurs de compilation natives sur Windows.
 */

import path from 'path';
import fs from 'fs';
import * as config from '../config';
import { writeJsonAtomic, readJsonSafe, cleanStaleTemp } from '../utils/atomicJson';
import log from '../utils/logger';
import type {
  GlobalData,
  GrantedRights,
  GuildSettings,
  Playlist,
  StoredTrack,
  TrackLoudness,
  TrackQuality,
  TransitionMarker,
} from '../types/data';

/**
 * Délai de regroupement des écritures. Une rafale de modifications ne provoque
 * qu'un seul passage sur le disque ; au-delà, la latence resterait perceptible
 * en cas d'arrêt brutal non intercepté.
 */
const SAVE_DEBOUNCE_MS = 120;

type SyncedTrackData = Partial<Pick<GlobalData, 'trackQuality' | 'trackLoudness' | 'bridges'>>;

class GuildDatabase {
  filepath: string;
  /** Réglages par serveur, tels qu'enregistrés (sans les valeurs par défaut). */
  cache: Map<string, GuildSettings>;
  globalData: GlobalData;
  _saveTimer: NodeJS.Timeout | null;
  _changeListeners: Array<() => void>;
  _onExit: () => void;

  constructor() {
    this.filepath = path.join(process.cwd(), 'data', 'settings.json');
    this.cache = new Map();
    /** Stockage global des playlists (commun a tous les salons) */
    this.globalData = { playlists: [], trackQuality: {}, trackLoudness: {}, bridges: {} };
    this._saveTimer = null;
    /** Prévenus à chaque modification : la synchronisation (src/sync/engine.ts) s'y abonne. */
    this._changeListeners = [];
    this._init();

    // Filet de sécurité : couvre aussi les process.exit() de redémarrage et
    // d'extinction, qui ne passent pas par close().
    this._onExit = () => this.flush();
    process.on('exit', this._onExit);
  }

  _init() {
    const dataDir = path.dirname(this.filepath);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    cleanStaleTemp(this.filepath);

    const data = readJsonSafe(this.filepath, '[Database]') as
      ({ __global__?: Partial<GlobalData> } & Record<string, unknown>) | null;
    if (!data) return;

    // Charger les donnees globales
    if (data.__global__) {
      this.globalData = { playlists: [], trackQuality: {}, trackLoudness: {}, bridges: {}, ...data.__global__ };
    }

    for (const [key, settings] of Object.entries(data)) {
      if (key === '__global__') continue;
      this.cache.set(key, settings as GuildSettings);
    }

    // Migration : deplacer les playlists par guild vers le stockage global
    this._migratePerGuildPlaylists();

    // Fichiers importés dont le dossier a changé de place (utils/relocate.js).
    const { relocateMovedFiles }: typeof import('../utils/relocate') = require('../utils/relocate');
    const relocated = relocateMovedFiles({
      global: this.globalData,
      guilds: [...this.cache.values()],
    });
    if (relocated > 0) {
      log.info(`[Database] ${relocated} imported file path(s) updated to the current files folder.`);
      this._save();
    }

    log.info('[Database] Data loaded from settings.json.');
  }

  /**
   * Migration unique : deplace les playlists stockees par guild vers le stockage global.
   * Les doublons (meme id) sont ignores.
   */
  _migratePerGuildPlaylists() {
    let migrated = false;
    const existingIds = new Set(this.globalData.playlists.map((p) => p.id));

    for (const [guildId, settings] of this.cache.entries()) {
      if (settings.playlists && settings.playlists.length > 0) {
        for (const pl of settings.playlists) {
          if (!existingIds.has(pl.id)) {
            this.globalData.playlists.push(pl);
            existingIds.add(pl.id);
          }
        }
        delete settings.playlists;
        this.cache.set(guildId, settings);
        migrated = true;
      }
    }

    if (migrated) {
      log.info('[Database] Migration of per-guild playlists to global storage done.');
      this._save();
    }
  }

  /** Programme un enregistrement ; les appels rapprochés sont regroupés. */
  _save() {
    for (const listener of this._changeListeners) {
      try {
        listener();
      } catch (err) {
        log.error('[Database] Change listener failed:', (err as Error).message);
      }
    }
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this._writeNow();
    }, SAVE_DEBOUNCE_MS);
    // Ne pas retenir la boucle d'événements pour un simple enregistrement
    if (typeof this._saveTimer.unref === 'function') this._saveTimer.unref();
  }

  /**
   * Force l'écriture immédiate de toute modification en attente.
   * Appelée à l'arrêt du process et par close().
   */
  flush() {
    if (!this._saveTimer) return;
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    this._writeNow();
  }

  _writeNow() {
    try {
      const data: Record<string, unknown> = { __global__: this.globalData };
      for (const [guildId, settings] of this.cache.entries()) {
        data[guildId] = settings;
      }
      writeJsonAtomic(this.filepath, data);
    } catch (err) {
      log.error('[Database] Error while writing settings.json', (err as Error).message);
    }
  }

  /**
   * Récupère les paramètres d'une guild, avec cache.
   * @returns Settings
   */
  getSettings(guildId: string): GuildSettings {
    const defaults = this._defaults();
    if (this.cache.has(guildId)) {
      return { ...defaults, ...this.cache.get(guildId) };
    }

    // Pas d'enregistrement ici : une simple lecture ne doit pas déclencher
    // d'écriture disque. Cette méthode est appelée en boucle (toutes les
    // secondes, pour chaque guild) ; les valeurs par défaut sont de toute
    // façon réappliquées à chaque lecture, et la première modification
    // réelle persistera l'entrée.
    const settings = { ...defaults, guildId };
    this.cache.set(guildId, settings);
    return { ...settings };
  }

  /**
   * Met à jour un ou plusieurs paramètres pour une guild.
   * @param updates - { duckingEnabled, duckingLevel, duckingDelay, duckingFade, baseVolume, broadcastMode }
   */
  updateSettings(guildId: string, updates: Partial<GuildSettings>) {
    // Si on définit un salon par défaut (non null), on le désactive sur tous les autres serveurs
    if (updates.defaultVoiceChannelId) {
      for (const [otherGuildId, settings] of this.cache.entries()) {
        if (otherGuildId !== guildId && settings.defaultVoiceChannelId) {
          settings.defaultVoiceChannelId = null;
          this.cache.set(otherGuildId, settings);
        }
      }
    }

    const current = this.getSettings(guildId);
    const merged = { ...current, ...updates, guildId };

    this.cache.set(guildId, merged);
    this._save();
  }

  _defaults(): GuildSettings {
    return {
      guildId: null,
      duckingEnabled: config.ducking.enabled,
      duckingLevel: config.ducking.level,
      duckingDelay: config.ducking.restoreDelay,
      duckingFade: config.ducking.fadeDuration,
      baseVolume: config.volume.defaultBase,
      broadcastMode: config.broadcast.defaultMode,
      playbackSpeed: '1.0',
      defaultVoiceChannelId: null,
      lastVoiceChannelId: null,
      mixEnabled: false,
      mixDuration: 5,
      mixType: 'volume',

      /**
       * Alignement du niveau sonore de tous les morceaux sur une meme
       * cible, en LUFS.
       *
       * Desactive par defaut : c'est un reglage qui recouvre ceux faits
       * piste par piste, et l'imposer d'entree ferait entendre des
       * corrections que personne n'a demandees.
       */
      lufsSyncEnabled: false,
      lufsSyncTarget: -14,

      fadeinEnabled: false,
      fadeinDuration: 5,
      fadeoutEnabled: true,
      fadeoutDuration: 5,

      /**
       * Destination du champ d'ajout : `queue`, `playlist`, `play` ou
       * `download`.
       *
       * Par serveur, comme les deux menus de qualité d'import qui la
       * voisinent dans la même boîte — et parce que trois de ses quatre
       * valeurs désignent des choses propres au serveur : sa file, sa
       * playlist active, sa lecture en cours.
       *
       * La file par défaut : c'est l'ajout qui n'engage à rien, le seul
       * qui ne coupe pas ce qui joue et n'écrit rien sur le disque.
       */
      addTarget: 'queue',

      /**
       * Conteneur des fichiers écrits sur le disque du bot : mp3, m4a,
       * flac, wav, ogg, opus ou webm.
       *
       * Ne concerne que la destination « Vers <dossier> » — les trois
       * autres n'écrivent aucun fichier. Le débit, lui, reste celui du
       * menu « Audio » : ce réglage-ci ne choisit que l'extension.
       *
       * MP3 par défaut : c'est le format qu'aucun lecteur ne refuse.
       */
      importFormat: 'mp3',

      /**
       * Délai de grâce avant que le bot ne quitte un salon vidé de ses
       * humains, **en secondes** — l'unité du curseur du tableau de bord,
       * et celle des réglages voisins.
       *
       * `config.presence.departureDelay` est en millisecondes : c'est la
       * valeur de repli du code, convertie ici une fois pour toutes.
       * `PresenceManager` refait la conversion en sens inverse au moment
       * d'armer le minuteur.
       *
       * Zéro est recevable : le bot s'en va dès le départ du dernier
       * auditeur, sans délai.
       */
      presenceDepartureDelay: Math.round(config.presence.departureDelay / 1000),
      /** Par salon : { channelId: [userId, ...] } — utilisateurs dont la détection vocale est désactivée */
      ignoredVoiceUsers: {},

      /**
       * Contrôle partagé : droits accordés aux invités, par compte Discord.
       *
       * `{ "<userId>": { playback, queue, playlists, volume } }`, les quatre
       * groupes de src/web/permissions.ts. Un compte absent de la table n'a
       * aucun droit — c'est aussi ce qui reste après révocation.
       *
       * Par serveur, et non par salon : le maître accorde à une personne,
       * pas à une personne dans un salon donné.
       */
      sharedControl: {},

      /**
       * Qualité appliquée aux médias récupérés depuis une source distante.
       * Sans effet sur les fichiers locaux, importés tels quels.
       */
      importAudioQuality: '320', // débit MP3 du préchargement, en kbps
      importVideoQuality: '720', // hauteur cible du flux vidéo, en pixels

      /**
       * Préchargement audio. Réglé depuis le tableau de bord, mais
       * consommé côté serveur par le PreloadManager : la valeur doit
       * vivre ici et non seulement dans le localStorage du navigateur.
       */
      preloading: {
        enabled: true,
        queueCount: 3,
        historyCount: 3,
        playlistCount: 3,
      },

      activePlaybackSource: 'queue',
      playlistCurrentIndex: 0,

      /**
       * Relecture de la playlist active depuis le début une fois arrivée
       * à sa dernière piste.
       *
       * Distinct du mode de répétition de discord-player, qui ne connaît
       * que la file d'attente réellement chargée : rejouer « la
       * playlist » suppose de la recharger depuis son premier titre,
       * même si la lecture avait démarré en plein milieu.
       */
      loopPlaylist: false,

      /**
       * Lecture aléatoire : la piste suivante est tirée au sort.
       *
       * Un mode, et non un mélange : la file garde son ordre, et c'est le
       * choix du titre suivant qui change. Mélanger pour de bon
       * demanderait de retenir l'ordre d'avant pour pouvoir le rendre, et
       * la file cesserait d'annoncer ce qui vient — deux inconvénients
       * qu'un tirage au moment de l'enchaînement n'a pas.
       *
       * Indépendant du bouclage de playlist : relire une playlist en la
       * rebattant est une demande courante, et les deux réglages tiennent
       * ensemble. Exclusif, en revanche, de la répétition de la piste —
       * celle-ci ne fait jamais avancer la file, il n'y aurait donc aucun
       * titre suivant à tirer.
       */
      shuffle: false,

      /**
       * La file d'attente, rangée salon vocal par salon vocal.
       *
       * `{ "<channelId>": [piste | aiguillage, ...] }`. Un salon
       * « soirée » et un salon « calme » ont chacun la leur et la
       * retrouvent au retour, là où une file unique par serveur suivait le
       * bot partout.
       *
       * C'est aussi le seul endroit où une transition peut attendre son
       * tour : elle a besoin d'une liste rangée pour désigner une
       * position, ce que le lecteur ne lui offrait pas. Voir
       * [channelQueue](../audio/channelQueue.js).
       */
      channelQueues: {},

      /**
       * Sauvegardes d'avant le rangement par salon.
       *
       * Gardées à `null` : `channelQueue` les relit une fois pour reverser
       * ce qu'une version antérieure y avait laissé, puis les efface.
       */
      queueBackupPersonal: null,
      queueBackupEveryone: null,
    };
  }

  getLastVoiceChannel(): { guildId: string | null; channelId: string | null } {
    return {
      guildId: this.globalData.lastGuildId || null,
      channelId: this.globalData.lastVoiceChannelId || null,
    };
  }

  setLastVoiceChannel(guildId: string | null, channelId: string | null) {
    if (guildId && channelId) {
      this.globalData.lastGuildId = guildId;
      this.globalData.lastVoiceChannelId = channelId;
      const settings = this.getSettings(guildId);
      settings.lastVoiceChannelId = channelId;
      this.cache.set(guildId, settings);
      this._save();
    }
  }

  /**
   * Fixe le salon sur lequel se poser au démarrage. À n'appeler qu'alors.
   *
   * **Le favori vaut à l'allumage, jamais à la reprise.** Lancer un bot éteint
   * est un début de session : le favori dit par où commencer, et c'est tout son
   * objet. Un redémarrage n'en est pas un — le process repart, pas l'écoute —
   * et doit ramener là où l'on était, exactement comme le fait déjà un
   * rechargement de page.
   *
   * La distinction ne se devine pas : c'est l'instance qui se relance qui la
   * transmet, par `IMP_RESTART` (cf. `systemHandlers.restartProcess`). Sans
   * elle, un salon marqué d'une étoile rapatriait tout le monde à chaque
   * redémarrage — y compris après une mise à jour installée en pleine écoute
   * ailleurs, ce qui n'était demandé par personne.
   *
   * Passé ce point, ni l'un ni l'autre ne valent plus rien de particulier :
   * tout le projet ne suit que le salon courant. L'écrire ici plutôt que de
   * consulter le favori partout est ce qui rend la règle tenable — chaque
   * lecture ailleurs en refaisait une préférence permanente, qui ramenait sans
   * fin le bot et le tableau de bord sur lui.
   *
   * Il n'y a qu'un favori, tous serveurs confondus (cf. `updateSettings`).
   *
   * @param options `resuming` : ce lancement
   *   poursuit une session précédente plutôt que d'en ouvrir une.
   *   Le salon retenu, et ce qui l'a désigné.
   */
  applyStartupChannel({ resuming = false }: { resuming?: boolean } = {}): {
    guildId: string;
    channelId: string;
    source: 'last' | 'favorite';
  } | null {
    const last = this.getLastVoiceChannel();
    if (resuming && last.guildId && last.channelId) {
      // Rien à écrire : c'est déjà le salon courant. Le rendre tout de
      // même permet à l'appelant de dire lequel des deux a tranché.
      return { guildId: last.guildId, channelId: last.channelId, source: 'last' };
    }

    for (const [guildId, settings] of this.cache.entries()) {
      if (!settings.defaultVoiceChannelId) continue;
      this.setLastVoiceChannel(guildId, settings.defaultVoiceChannelId);
      return {
        guildId,
        channelId: settings.defaultVoiceChannelId,
        source: 'favorite',
      };
    }

    // Aucun favori. Le dernier salon visité reste le meilleur point de
    // départ ; c'est aussi ce qui rend l'allumage identique à la reprise
    // pour qui n'a jamais posé d'étoile.
    if (last.guildId && last.channelId) {
      return { guildId: last.guildId, channelId: last.channelId, source: 'last' };
    }
    return null;
  }

  // --- Qualite souhaitee par piste (commune a tous les salons) ---

  /**
   * Qualite d'import retenue pour une piste, ou null si jamais figee.
   *
   * Indexee par URL : une meme piste apparait dans la file, l'historique et
   * les playlists, et doit y afficher la meme valeur.
   */
  getTrackQuality(url: string): { audio: string; video: string } | null {
    if (!url) return null;
    return this.globalData.trackQuality?.[url] || null;
  }

  /**
   * Fige la qualite d'une piste si elle ne l'est pas encore.
   *
   * Les reglages de la box « Ajouter un fichier » sont globaux et changent au
   * gre des ajouts suivants : sans instantane a la premiere rencontre, une
   * piste ajoutee en 192 kbps afficherait 320 des que le menu deroulant
   * bougerait. Ne reecrit jamais une valeur deja figee.
   *
   * @param defauts - Reglages courants de la guild
   */
  ensureTrackQuality(url: string, defaults: TrackQuality): TrackQuality {
    if (!url) return defaults;
    if (!this.globalData.trackQuality) this.globalData.trackQuality = {};

    const existing = this.globalData.trackQuality[url];
    if (existing && existing.audio && existing.video) return existing;

    const pinned = {
      audio: existing?.audio || defaults.audio,
      video: existing?.video || defaults.video,
    };
    this.globalData.trackQuality[url] = pinned;
    this._save();
    return pinned;
  }

  /**
   * Change la qualite souhaitee d'une piste.
   * @param defaults - Repli si la piste n'etait pas figee
   */
  setTrackQuality(url: string, patch: { audio?: string; video?: string }, defaults: { audio: string; video: string }) {
    if (!url) return;
    if (!this.globalData.trackQuality) this.globalData.trackQuality = {};

    const currentQuality = this.globalData.trackQuality[url] || { ...defaults };
    this.globalData.trackQuality[url] = {
      audio: patch.audio || currentQuality.audio,
      video: patch.video || currentQuality.video,
    };
    this._save();
  }

  // --- Niveau sonore par piste (commun a tous les salons) ---

  /**
   * Sonie d'une piste : ce qu'elle vaut, et ce qu'on veut qu'elle vaille.
   *
   * `measured` et `peak` viennent de l'analyse du fichier ; `target` est le
   * reglage de l'utilisateur. Les deux vivent dans la meme entree mais n'ont
   * pas la meme duree de vie : la mesure est definitive, la cible se change
   * et se retire.
   *
   * Indexee par URL, comme la qualite : une meme piste apparait dans la file,
   * l'historique et les playlists, et doit s'y entendre pareil.
   */
  getTrackLoudness(url: string): { measured?: number; peak?: number; target?: number } | null {
    if (!url) return null;
    return this.globalData.trackLoudness?.[url] || null;
  }

  /**
   * Enregistre la mesure d'une piste, sans toucher a la cible.
   */
  setTrackLoudnessMeasure(url: string, measure: { measured: number; peak: number }) {
    if (!url || !measure || !Number.isFinite(measure.measured)) return;
    if (!this.globalData.trackLoudness) this.globalData.trackLoudness = {};

    const entry: TrackLoudness = this.globalData.trackLoudness[url] || {};
    entry.measured = measure.measured;
    entry.peak = Number.isFinite(measure.peak) ? measure.peak : 0;
    this.globalData.trackLoudness[url] = entry;
    this._save();
  }

  /**
   * Fixe — ou retire — la cible d'une piste, sans toucher a la mesure.
   *
   * Retirer la cible n'est pas la ramener a la mesure : c'est dire qu'il n'y
   * a plus rien a corriger. La distinction compte pour la synchronisation,
   * qui recouvre les cibles sans les effacer et doit pouvoir rendre exactement
   * l'etat d'avant.
   *
   * @param target - null efface le reglage
   */
  setTrackLoudnessTarget(url: string, target: number | null) {
    if (!url) return;
    if (!this.globalData.trackLoudness) this.globalData.trackLoudness = {};

    const entry: TrackLoudness = this.globalData.trackLoudness[url] || {};
    if (target === null || target === undefined) {
      if (entry.target === undefined) return;
      delete entry.target;
    } else {
      if (!Number.isFinite(target)) return;
      if (entry.target === target) return;
      entry.target = target;
    }

    this.globalData.trackLoudness[url] = entry;
    this._save();
  }

  // --- Pont des sources sans audio diffusable (commun a tous les salons) ---

  /**
   * URL reellement diffusable retenue pour une piste dont la source ne sert
   * que des metadonnees — un titre Spotify, notamment.
   *
   * Spotify est protege : son extracteur ne rend jamais de flux et delegue a
   * un autre extracteur, qui va chercher l'enregistrement ailleurs. Cette
   * resolution passe par une recherche textuelle, dont le premier resultat
   * n'est stable ni dans le temps ni d'un chemin de lecture a l'autre : le
   * prechargement et la lecture directe pouvaient ainsi retenir deux videos
   * differentes pour un meme titre, de durees differentes.
   *
   * Memoriser le choix une fois pour toutes rend la piste identique dans les
   * deux modes de diffusion, apres une eviction de cache comme apres un
   * redemarrage.
   *
   * @param url - URL de la source (Spotify)
   * @returns URL diffusable, ou null si aucune n'a ete retenue
   */
  getBridge(url: string): string | null {
    if (!url) return null;
    return this.globalData.bridges?.[url] || null;
  }

  /**
   * Retient l'URL diffusable d'une piste, sans jamais ecraser un choix deja
   * fait : la stabilite est tout l'interet de ce stockage.
   *
   * @param url - URL de la source (Spotify)
   * @param resolue - URL diffusable retenue
   * @returns L'URL effectivement retenue, ancienne ou nouvelle
   */
  setBridge(url: string, resolvedUrl: string): string {
    if (!url || !resolvedUrl) return resolvedUrl;
    if (!this.globalData.bridges) this.globalData.bridges = {};

    const existing = this.globalData.bridges[url];
    if (existing) return existing;

    this.globalData.bridges[url] = resolvedUrl;
    this._save();
    return resolvedUrl;
  }

  /**
   * Oublie le pont d'une piste, pour qu'une prochaine lecture le resolve a
   * nouveau. Utile lorsque la video retenue a ete supprimee a la source.
   */
  clearBridge(url: string) {
    if (!url || !this.globalData.bridges?.[url]) return;
    delete this.globalData.bridges[url];
    this._save();
  }

  // --- Dossier de telechargement (commun a tous les salons) ---

  /**
   * Dossier ou ecrire les fichiers telecharges, ou null si l'utilisateur n'en
   * a jamais choisi.
   *
   * Global et non par serveur : c'est une propriete de la machine qui heberge
   * le bot, pas du salon depuis lequel on demande le morceau. Le meme disque
   * sert les deux, et devoir rechoisir son dossier a chaque serveur n'aurait
   * aucun sens.
   *
   * Le nul est rendu tel quel plutot que remplace ici par le dossier par
   * defaut : cette classe ne connait pas le systeme de fichiers, et c'est
   * utils/downloadDir.js qui sait ou tombe le defaut.
   */
  getDownloadDir(): string | null {
    return this.globalData.downloadDir || null;
  }

  /**
   * Retient le dossier choisi. `null` remet le defaut.
   *
   * Aucune validation ici : le chemin arrive deja verifie de la route qui
   * l'accepte, et cette classe n'a pas a decider si un dossier existe — elle
   * ne saurait de toute facon pas quoi faire du refus.
   */
  setDownloadDir(dir: string | null) {
    this.globalData.downloadDir = dir || null;
    this._save();
  }

  // --- Methodes globales pour les playlists (communes a tous les salons) ---

  /**
   * Retourne la liste globale des playlists.
   */
  getGlobalPlaylists(): Playlist[] {
    return this.globalData.playlists || [];
  }

  createPlaylist(_guildId: string | null, name: string): Playlist {
    const newPlaylist: Playlist = {
      id: 'playlist_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      name: name || 'Nouvelle Playlist',
      tracks: [],
    };
    this.globalData.playlists.push(newPlaylist);
    this._save();
    return newPlaylist;
  }

  reorderPlaylists(fromIndex: number | null, toIndex: number | null, playlistOrder?: string[]): boolean {
    if (!this.globalData.playlists) this.globalData.playlists = [];
    if (Array.isArray(playlistOrder) && playlistOrder.length > 0) {
      const map = new Map(this.globalData.playlists.map((p) => [p.id, p]));
      const newPlaylists: Playlist[] = [];
      for (const id of playlistOrder) {
        if (map.has(id)) {
          newPlaylists.push(map.get(id)!);
          map.delete(id);
        }
      }
      for (const p of map.values()) {
        newPlaylists.push(p);
      }
      this.globalData.playlists = newPlaylists;
      this._save();
      return true;
    } else if (
      typeof fromIndex === 'number' &&
      typeof toIndex === 'number' &&
      fromIndex >= 0 &&
      fromIndex < this.globalData.playlists.length &&
      toIndex >= 0 &&
      toIndex < this.globalData.playlists.length
    ) {
      const [moved] = this.globalData.playlists.splice(fromIndex, 1);
      this.globalData.playlists.splice(toIndex, 0, moved);
      this._save();
      return true;
    }
    return false;
  }

  renamePlaylist(_guildId: string | null, playlistId: string, newName: string) {
    const playlist = this.globalData.playlists.find((p) => p.id === playlistId);
    if (playlist) {
      playlist.name = newName || 'Sans nom';
      this._save();
    }
  }

  deletePlaylist(_guildId: string | null, playlistId: string) {
    this.globalData.playlists = this.globalData.playlists.filter((p) => p.id !== playlistId);
    // Remettre la source de lecture sur 'queue' pour tous les guilds qui utilisaient cette playlist
    for (const [gId, settings] of this.cache.entries()) {
      if (settings.activePlaybackSource === playlistId) {
        settings.activePlaybackSource = 'queue';
        settings.playlistCurrentIndex = 0;
        this.cache.set(gId, settings);
      }
    }
    this._save();
  }

  addTrackToPlaylist(
    _guildId: string | null,
    playlistId: string,
    track: Partial<StoredTrack> & { title: string },
    targetIndex?: number,
  ) {
    const playlist = this.globalData.playlists.find((p) => p.id === playlistId);
    if (playlist) {
      const trackData: StoredTrack = {
        title: track.title,
        author: track.author || 'Inconnu',
        duration: track.duration || '0:00',
        thumbnail: track.thumbnail || null,
        url: track.url || null,
        queryType: track.queryType || null,
      };
      if (typeof targetIndex === 'number' && targetIndex >= 0 && targetIndex <= playlist.tracks.length) {
        playlist.tracks.splice(targetIndex, 0, trackData);
      } else {
        playlist.tracks.push(trackData);
      }
      this._save();
    }
  }

  /**
   * Insère un aiguillage dans une playlist.
   *
   * Une méthode à part parce qu'`addTrackToPlaylist` recopie champ par champ
   * ce qu'elle sait d'une piste : passée par elle, une transition perdrait
   * en chemin sa cible et son drapeau, et se rangerait dans la playlist comme
   * un morceau sans titre ni adresse.
   *
   * @param index - Position d'insertion ; en fin de liste au-delà.
   * @param target - `queue`, ou l'identifiant d'une playlist.
   * @returns La transition posée.
   */
  insertPlaylistTransition(playlistId: string, index: number, target: string): TransitionMarker | null {
    const playlist = this.globalData.playlists.find((p) => p.id === playlistId);
    if (!playlist) return null;

    const transitions: typeof import('../audio/transitions') = require('../audio/transitions');
    const marker = transitions.create(target) as TransitionMarker;

    if (!Array.isArray(playlist.tracks)) playlist.tracks = [];
    const at =
      typeof index === 'number' && index >= 0 && index <= playlist.tracks.length ? index : playlist.tracks.length;

    playlist.tracks.splice(at, 0, marker);
    this._save();
    return marker;
  }

  /**
   * Retire un aiguillage, désigné par son identifiant.
   *
   * Par l'identifiant et non par l'indice : une transition est consommée
   * depuis le moteur de lecture, à un moment où la liste a pu bouger sous
   * elle — un titre ajouté, un autre supprimé depuis le tableau de bord.
   *
   * @returns true si elle était encore là.
   */
  /**
   * Change la destination d'un aiguillage déjà posé.
   *
   * Par l'identifiant, comme le retrait : la ligne a pu se déplacer depuis
   * l'ouverture du menu, et un indice désignerait alors sa voisine.
   *
   * @returns true si l'aiguillage était encore là.
   */
  setPlaylistTransitionTarget(playlistId: string, transitionId: string, target: string): boolean {
    const playlist = this.globalData.playlists.find((p) => p.id === playlistId);
    if (!playlist || !Array.isArray(playlist.tracks)) return false;

    const transitions: typeof import('../audio/transitions') = require('../audio/transitions');
    const marker = playlist.tracks.find(
      (t): t is TransitionMarker =>
        !!t && t.isTransition === true && t.id === transitionId && transitions.isTransition(t),
    );
    if (!marker) return false;

    marker.target = target;
    this._save();
    return true;
  }

  removePlaylistTransition(playlistId: string, transitionId: string): boolean {
    const playlist = this.globalData.playlists.find((p) => p.id === playlistId);
    if (!playlist || !Array.isArray(playlist.tracks)) return false;

    const transitions: typeof import('../audio/transitions') = require('../audio/transitions');
    const at = playlist.tracks.findIndex(
      (t) => t && t.isTransition === true && t.id === transitionId && transitions.isTransition(t),
    );
    if (at === -1) return false;

    playlist.tracks.splice(at, 1);
    this._save();
    return true;
  }

  removeTrackFromPlaylist(_guildId: string | null, playlistId: string, index: number) {
    const playlist = this.globalData.playlists.find((p) => p.id === playlistId);
    if (playlist && index >= 0 && index < playlist.tracks.length) {
      playlist.tracks.splice(index, 1);
      this._save();
    }
  }

  movePlaylistTrack(_guildId: string | null, playlistId: string, fromIndex: number, toIndex: number) {
    const playlist = this.globalData.playlists.find((p) => p.id === playlistId);
    if (
      playlist &&
      fromIndex >= 0 &&
      fromIndex < playlist.tracks.length &&
      toIndex >= 0 &&
      toIndex < playlist.tracks.length
    ) {
      const [track] = playlist.tracks.splice(fromIndex, 1);
      playlist.tracks.splice(toIndex, 0, track);
      this._save();
    }
  }

  /**
   * Active ou désactive la détection vocale d'un utilisateur dans un salon donné.
   * @param enabled - true = détection activée, false = désactivée
   */
  toggleVoiceDetection(guildId: string, channelId: string, userId: string, enabled: boolean) {
    const settings = this.getSettings(guildId);
    if (!settings.ignoredVoiceUsers) {
      settings.ignoredVoiceUsers = {};
    }
    if (!settings.ignoredVoiceUsers[channelId]) {
      settings.ignoredVoiceUsers[channelId] = [];
    }

    const list = settings.ignoredVoiceUsers[channelId];
    const idx = list.indexOf(userId);

    if (!enabled && idx === -1) {
      // Ajouter à la liste d'ignorés
      list.push(userId);
    } else if (enabled && idx !== -1) {
      // Retirer de la liste d'ignorés
      list.splice(idx, 1);
    }

    // Nettoyer les canaux vides
    if (list.length === 0) {
      delete settings.ignoredVoiceUsers[channelId];
    }

    this.cache.set(guildId, settings);
    this._save();
  }

  /**
   * Droits accordés à un invité sur un serveur.
   *
   * Rend toujours le catalogue entier, faux par défaut : les appelants n'ont
   * ainsi jamais à distinguer « jamais invité » de « invité puis tout retiré ».
   *
   * `sanitize` relit au passage les jeux de droits écrits par une version
   * antérieure, où ils tenaient en quatre groupes — voir web/permissions.js.
   *
   * @returns Un booléen par droit du catalogue.
   */
  getUserPermissions(guildId: string, userId: string): GrantedRights {
    const { sanitize }: typeof import('../web/permissions') = require('../web/permissions');
    const settings = this.getSettings(guildId);
    return sanitize(settings.sharedControl?.[String(userId)]);
  }

  /**
   * Accorde ou retire des droits à un invité.
   *
   * Un invité qui n'a plus aucun droit sort de la table plutôt que d'y rester
   * avec vingt-neuf `false` : le fichier de réglages ne garde ainsi trace que
   * des partages réellement en vigueur. C'est aussi pourquoi l'admission se
   * range à part, dans `admittedGuests` — voir `admitGuest`.
   *
   * Seuls les droits accordés sont écrits, et non le catalogue entier : le
   * fichier reste lisible, et un droit ajouté plus tard au catalogue naît
   * fermé pour tout le monde plutôt que d'hériter d'un `false` figé.
   *
   * @param permissions Droits bruts, assainis avant enregistrement.
   * @returns Le jeu complet, tel qu'il est en vigueur.
   */
  setUserPermissions(guildId: string, userId: string, permissions: object): GrantedRights {
    const { sanitize, hasAny, granted }: typeof import('../web/permissions') = require('../web/permissions');
    const settings = this.getSettings(guildId);
    if (!settings.sharedControl) settings.sharedControl = {};

    const clean = sanitize(permissions);
    if (hasAny(clean)) {
      settings.sharedControl[String(userId)] = granted(clean).reduce((acc: GrantedRights, key: string) => {
        acc[key] = true;
        return acc;
      }, {});
    } else {
      delete settings.sharedControl[String(userId)];
    }

    this.cache.set(guildId, settings);
    this._save();
    return clean;
  }

  /**
   * Retire tous les droits d'un invité sur un serveur.
   */
  revokeUserPermissions(guildId: string, userId: string) {
    const settings = this.getSettings(guildId);
    if (!settings.sharedControl?.[String(userId)]) return;
    delete settings.sharedControl[String(userId)];
    this.cache.set(guildId, settings);
    this._save();
  }

  /**
   * Admet un invité, sans rien lui accorder.
   *
   * Être admis et avoir des droits sont deux choses, et les confondre coûtait
   * cher : `setUserPermissions` retire de la table l'invité qui n'a plus aucun
   * droit — c'est ce qui empêche le fichier de se remplir de « quatre fois
   * non » —, si bien qu'accepter quelqu'un sans lui accorder quoi que ce soit
   * le faisait aussitôt disparaître, et retomber dans la file des demandes.
   *
   * L'admission dit seulement « je sais qui c'est, et je ne le refuse pas ».
   * Les droits se cochent ensuite, un par un.
   */
  admitGuest(guildId: string, userId: string) {
    const settings = this.getSettings(guildId);
    const list = Array.isArray(settings.admittedGuests) ? settings.admittedGuests : [];
    const id = String(userId);
    if (list.includes(id)) return;

    settings.admittedGuests = [...list, id];
    this.cache.set(guildId, settings);
    this._save();
  }

  /**
   * Retire une admission. L'invité redevient un inconnu qui frappe.
   */
  dismissGuest(guildId: string, userId: string) {
    const settings = this.getSettings(guildId);
    const list = Array.isArray(settings.admittedGuests) ? settings.admittedGuests : [];
    const id = String(userId);
    if (!list.includes(id)) return;

    settings.admittedGuests = list.filter((u) => u !== id);
    this.cache.set(guildId, settings);
    this._save();
  }

  /**
   * Les invités admis sur ce serveur, droits ou non.
   */
  getAdmittedGuests(guildId: string): string[] {
    const list = this.getSettings(guildId).admittedGuests;
    return Array.isArray(list) ? list.map(String) : [];
  }

  /**
   * Tous les partages en vigueur sur un serveur.
   * @returns userId → droits.
   */
  getSharedControl(guildId: string): Record<string, GrantedRights> {
    return this.getSettings(guildId).sharedControl || {};
  }

  /**
   * Enregistre la demande d'un droit par un invité.
   *
   * Rangée avec les droits, et donc écrite sur le disque : une demande faite
   * pendant que le maître est absent doit l'attendre, y compris à travers un
   * redémarrage du bot. Une demande déjà en attente n'est pas refaite — ni
   * rajeunie, pour que l'ordre d'arrivée reste celui des premières.
   *
   * @param action Droit du catalogue.
   * @returns Vrai si la demande est nouvelle.
   */
  addRightRequest(guildId: string, userId: string, action: string): boolean {
    const settings = this.getSettings(guildId);
    const all: Record<string, Record<string, number>> = settings.rightRequests &&
    typeof settings.rightRequests === 'object'
      ? settings.rightRequests
      : {};
    const id = String(userId);
    const mine = all[id] && typeof all[id] === 'object' ? all[id] : {};
    if (mine[action]) return false;

    settings.rightRequests = { ...all, [id]: { ...mine, [action]: Date.now() } };
    this.cache.set(guildId, settings);
    this._save();
    return true;
  }

  /**
   * Retire des demandes : une seule si `action` est donnée, toutes sinon.
   */
  removeRightRequests(guildId: string, userId: string, action?: string) {
    const settings = this.getSettings(guildId);
    const all = settings.rightRequests;
    const id = String(userId);
    if (!all || !all[id]) return;

    const rest = { ...all };
    if (action) {
      const mine = { ...all[id] };
      if (!mine[action]) return;
      delete mine[action];
      if (Object.keys(mine).length) rest[id] = mine;
      else delete rest[id];
    } else {
      delete rest[id];
    }

    settings.rightRequests = rest;
    this.cache.set(guildId, settings);
    this._save();
  }

  /**
   * Les demandes en attente sur un serveur.
   * @returns userId → droit → horodatage.
   */
  getRightRequests(guildId: string): Record<string, Record<string, number>> {
    const all = this.getSettings(guildId).rightRequests;
    return all && typeof all === 'object' ? all : {};
  }

  /**
   * Met en sourdine, ou non, les demandes d'un invité.
   *
   * Un invité en sourdine voit toujours ce qui lui est refusé, mais ne peut
   * plus rien demander. Ses demandes déjà en attente partent avec la mise en
   * sourdine : c'est précisément ce que le maître ne veut plus voir.
   */
  setRightRequestsMuted(guildId: string, userId: string, muted: boolean) {
    const settings = this.getSettings(guildId);
    const list = Array.isArray(settings.mutedRightRequests) ? settings.mutedRightRequests.map(String) : [];
    const id = String(userId);
    const next = muted ? (list.includes(id) ? list : [...list, id]) : list.filter((u) => u !== id);

    settings.mutedRightRequests = next;
    this.cache.set(guildId, settings);
    this._save();
    if (muted) this.removeRightRequests(guildId, id);
  }

  /**
   * Les invités dont les demandes sont en sourdine sur ce serveur.
   */
  getMutedRightRequests(guildId: string): string[] {
    const list = this.getSettings(guildId).mutedRightRequests;
    return Array.isArray(list) ? list.map(String) : [];
  }

  /**
   * Vérifie si la détection vocale est désactivée pour un utilisateur dans un salon.
   * @returns true si l'utilisateur est ignoré (détection OFF)
   */
  isVoiceDetectionDisabled(guildId: string, channelId: string | null, userId: string): boolean {
    const settings = this.getSettings(guildId);
    // Sans salon (null), aucune entrée ne correspond : rien n'est désactivé.
    const ignored = settings.ignoredVoiceUsers?.[channelId as string];
    return ignored ? ignored.includes(userId) : false;
  }

  // --- Synchronisation entre PC (src/sync/) ---

  /**
   * Appelle `listener` à chaque modification des données.
   */
  onChange(listener: () => void) {
    if (typeof listener === 'function') this._changeListeners.push(listener);
  }

  /** Ce que la synchronisation lit : playlists, réglages par piste et réglages de chaque serveur. */
  getSyncSource() {
    return {
      playlists: this.globalData.playlists || [],
      trackQuality: this.globalData.trackQuality || {},
      trackLoudness: this.globalData.trackLoudness || {},
      bridges: this.globalData.bridges || {},
      guilds: [...this.cache.entries()].map(([guildId, settings]): [string, GuildSettings] => [
        guildId,
        { ...this._defaults(), ...settings },
      ]),
    };
  }

  /** Pose une playlist reçue d'un autre PC, à sa place si elle existe déjà, sinon à la fin. */
  setSyncedPlaylist(playlist: Playlist) {
    if (!playlist || typeof playlist.id !== 'string') return;
    if (!Array.isArray(playlist.tracks)) playlist.tracks = [];
    const index = this.globalData.playlists.findIndex((p) => p.id === playlist.id);
    if (index >= 0) this.globalData.playlists[index] = playlist;
    else this.globalData.playlists.push(playlist);
    this._save();
  }

  /** Retire une playlist supprimée sur un autre PC. */
  removeSyncedPlaylist(playlistId: string) {
    if (!this.globalData.playlists.some((p) => p.id === playlistId)) return;
    this.deletePlaylist(null, playlistId);
  }

  /** Remet les playlists dans l'ordre reçu ; celles que l'ordre ne cite pas restent à la fin. */
  setSyncedPlaylistOrder(order: string[]) {
    if (Array.isArray(order) && order.length > 0) this.reorderPlaylists(null, null, order);
  }

  /** Réglages par piste reçus d'un autre PC (qualité, volume mesuré, liens de remplacement). */
  setSyncedTrackData({ trackQuality, trackLoudness, bridges }: SyncedTrackData = {}) {
    const isMap = <T>(v: T | undefined): v is T => !!v && typeof v === 'object' && !Array.isArray(v);
    if (isMap(trackQuality)) this.globalData.trackQuality = trackQuality;
    if (isMap(trackLoudness)) this.globalData.trackLoudness = trackLoudness;
    if (isMap(bridges)) this.globalData.bridges = bridges;
    this._save();
  }

  /** Réglages d'écoute d'un serveur Discord reçus d'un autre PC (les autres réglages du serveur ne bougent pas). */
  setSyncedGuildSettings(guildId: string, values: Partial<GuildSettings>) {
    if (!values || typeof values !== 'object') return;
    const current = this.cache.has(guildId) ? this.cache.get(guildId)! : ({ guildId } as GuildSettings);
    this.cache.set(guildId, { ...current, ...values, guildId });
    this._save();
  }

  close() {
    this.flush();
    process.removeListener('exit', this._onExit);
  }
}

const database = new GuildDatabase();
export default database;
