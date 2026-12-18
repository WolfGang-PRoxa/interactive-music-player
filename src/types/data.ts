/**
 * Les données que le bot garde sur le disque (data/settings.json) et qu'il
 * synchronise entre PC : réglages par serveur, playlists, et ce qu'il retient
 * de chaque piste.
 */

/** Une piste rangée : dans une playlist, la file d'un salon, une sauvegarde. */
export interface StoredTrack {
  title: string;
  author: string;
  duration: string;
  thumbnail: string | null;
  url: string | null;
  queryType?: string | null;
  isTransition?: undefined;
  /** Données de l'extracteur, et son nom, quand la piste vient du lecteur. */
  raw?: object;
  extractorName?: string | null;
  /** Durée en millisecondes, quand la source la connaît. */
  durationMS?: number;
}

/**
 * Un aiguillage posé dans une liste de pistes : arrivée là, la lecture part
 * vers une autre source (voir src/audio/transitions).
 */
export interface TransitionMarker {
  isTransition: true;
  id: string;
  /** La source visée : `queue` ou l'identifiant d'une playlist. */
  target: string;
  url: string;
  title: string;
  author: string;
  duration: string;
  thumbnail: null;
}

export type ListEntry = StoredTrack | TransitionMarker;

/** Sauvegarde de file d'avant src/audio/channelQueue (lue une fois, puis effacée). */
export interface LegacyQueueBackup {
  tracks?: ListEntry[];
  /** Du temps où le module portait des noms français. */
  pistes?: ListEntry[];
  virtualCurrentTrack?: ListEntry | null;
  virtualTracks?: ListEntry[];
}

/**
 * Ce que la plupart des fonctions lisent d'une piste, qu'elle vienne de
 * discord-player (Track), du disque (StoredTrack) ou d'un aiguillage.
 */
export interface TrackLike {
  url?: string | null;
  title?: string;
  author?: string;
  duration?: string;
  thumbnail?: string | null;
  isTransition?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: ListEntry[];
}

/** Qualité d'import figée pour une piste. */
export interface TrackQuality {
  audio: string;
  video: string;
}

/** Sonie d'une piste : sa mesure, et la cible choisie. */
export interface TrackLoudness {
  measured?: number;
  peak?: number;
  target?: number;
}

/** Ce qui est commun à tous les serveurs. */
export interface GlobalData {
  playlists: Playlist[];
  trackQuality: Record<string, TrackQuality>;
  trackLoudness: Record<string, TrackLoudness>;
  /** URL diffusable retenue pour une piste qui n'en a pas (Spotify). */
  bridges: Record<string, string>;
  downloadDir?: string | null;
  lastGuildId?: string | null;
  lastVoiceChannelId?: string | null;
}

/** Droits d'un invité, par groupe (voir src/web/permissions). */
export type GrantedRights = Record<string, boolean>;

/** Réglages d'un serveur Discord. */
export interface GuildSettings {
  guildId: string | null;
  duckingEnabled: boolean;
  duckingLevel: number;
  duckingDelay: number;
  duckingFade: number;
  baseVolume: number;
  broadcastMode: 'everyone' | 'personal';
  playbackSpeed: string;
  defaultVoiceChannelId: string | null;
  lastVoiceChannelId: string | null;
  mixEnabled: boolean;
  mixDuration: number;
  mixType: string;
  lufsSyncEnabled: boolean;
  lufsSyncTarget: number;
  fadeinEnabled: boolean;
  fadeinDuration: number;
  fadeoutEnabled: boolean;
  fadeoutDuration: number;
  addTarget: string;
  importFormat: string;
  presenceDepartureDelay: number;
  /** Par salon : les utilisateurs dont la voix ne baisse pas la musique. */
  ignoredVoiceUsers: Record<string, string[]>;
  /** Droits accordés aux invités, par compte Discord. */
  sharedControl: Record<string, GrantedRights>;
  importAudioQuality: string;
  importVideoQuality: string;
  preloading: {
    enabled: boolean;
    queueCount: number;
    historyCount: number;
    playlistCount: number;
  };
  /** `queue` ou l'identifiant de la playlist en lecture. */
  activePlaybackSource: string;
  playlistCurrentIndex: number;
  loopPlaylist: boolean;
  shuffle: boolean;
  /** La file d'attente de chaque salon vocal. */
  channelQueues: Record<string, ListEntry[]>;
  /** Sauvegardes d'avant le rangement par salon, relues une fois puis effacées. */
  queueBackupPersonal: LegacyQueueBackup | null;
  queueBackupEveryone: LegacyQueueBackup | null;
  /** Invités admis par le maître. */
  admittedGuests?: string[];
  /** Droits demandés par les invités : action → date de la demande. */
  rightRequests?: Record<string, Record<string, number>>;
  /** Invités dont les demandes de droits sont tues. */
  mutedRightRequests?: string[];
  /** Ancien emplacement des playlists (avant leur stockage global). */
  playlists?: Playlist[];
}

/**
 * Une piste telle que la garde la sauvegarde de lecture
 * (data/playback_state.json), et telle que la manipule le mode personnel,
 * où la file n'existe que sur le papier.
 */
export interface SavedTrack {
  title: string;
  author: string;
  duration: string;
  thumbnail: string | null;
  url: string | null;
  queryType?: string | null;
  raw?: object;
  extractorName?: string | null;
  /** Durée en millisecondes, quand la source la connaît. */
  durationMS?: number;
}

/** Ce que `new Track(player, …)` de discord-player accepte. */
export type TrackInit = ConstructorParameters<typeof import('discord-player').Track>[1];

/** L'état de lecture d'un salon vocal, retrouvé quand le bot y revient. */
export interface ChannelState {
  isPlaying: boolean;
  isPaused: boolean;
  repeatMode: number;
  currentTrack: SavedTrack | null;
  currentProgress: number;
  savedAt?: number;
  queue: SavedTrack[];
  history: SavedTrack[];
}

/** La sauvegarde de lecture d'un serveur. */
export interface GuildPlaybackState {
  guildId: string;
  activeChannelId: string | null;
  channels: Record<string, ChannelState>;
  /** Format d'avant le rangement par salon : un seul état, à plat. */
  channelId?: string;
  isPlaying?: boolean;
  isPaused?: boolean;
  repeatMode?: number;
  currentTrack?: SavedTrack | null;
  currentProgress?: number;
  queue?: SavedTrack[];
  history?: SavedTrack[];
}
