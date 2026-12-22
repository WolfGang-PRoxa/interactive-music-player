/**
 * Ce que le bot envoie au tableau de bord.
 *
 * Partagé par les deux côtés : src/web/WebServer.ts produit ces formes,
 * src/web/client/ les lit. Un champ renommé d'un côté ne compile plus de
 * l'autre. Rien d'ici ne doit donc dépendre de Node ni de discord.js.
 */

/** Changement de qualité en cours sur une piste déjà en cache. */
export interface Requalify {
  from: string | null;
  to: string;
  direction: 'up' | 'down' | null;
  progress?: number;
}

/** Niveau sonore d'une piste, tel que son menu l'affiche (voir `trackLoudness`). */
export interface TrackLoudnessView {
  status: string;
  measured: number | null;
  peak: number | null;
  target: number | null;
  customized: boolean;
  synced: boolean;
  gainDb: number;
  /** De 0 (intact) à 1 (saturé). */
  degradation: number;
}

/**
 * Une ligne d'une liste de lecture : un morceau, ou un aiguillage
 * (`isTransition`), qui n'a alors que `id`, `target` et `url`.
 */
export interface DashboardTrack {
  url: string | null;
  title?: string;
  author?: string | null;
  duration?: string;
  thumbnail?: string | null;
  isTransition?: boolean;
  id?: string;
  /** Aiguillage : la source visée, `queue` ou l'identifiant d'une playlist. */
  target?: string;
  /** Fichier importé sur un autre PC, absent de celui-ci. */
  elsewhere?: boolean;
  isPreloaded?: boolean;
  isPreloading?: boolean;
  preloadProgress?: number;
  isLocal?: boolean;
  hasVideo?: boolean;
  cachedAudioQuality?: string | null;
  desiredAudioQuality?: string;
  desiredVideoQuality?: string;
  requalify?: Requalify | null;
  loudness?: TrackLoudnessView;
}

export interface DashboardPlaylist {
  id: string;
  name: string;
  tracks: DashboardTrack[];
}

export interface Progress {
  current: string;
  currentMs: number;
  total: string;
  totalMs: number;
  percent: number;
}

/** Un des deux morceaux d'un fondu enchaîné mené par le bot. */
export interface CrossfadePart {
  url: string | null;
  positionMs: number;
  durationMs: number;
  ratio: number;
  track?: DashboardTrack | null;
}

export interface Crossfade {
  outgoing: CrossfadePart;
  incoming: CrossfadePart;
}

/** Le bot attend un auditeur pour reprendre. */
export interface ListenerWait {
  playing: boolean;
  channelName: string | null;
}

export interface BotStats {
  memory: { rss: number; heapUsed: number; heapTotal: number; external: number };
  uptime: number;
  timestamp: number;
}

/** Ce qui avance chaque seconde. */
export interface PlaybackPosition {
  progress: Progress | null;
  isPlaying: boolean;
  isPaused: boolean;
  listenerWait?: ListenerWait | null;
  mixTransition?: Crossfade | null;
}

export interface DashboardVoiceChannel {
  id: string;
  name: string;
  userCount: number;
  botConnected: boolean;
  isPlaying: boolean;
  isPaused: boolean;
}

export interface DashboardGuild {
  id: string;
  name: string;
  defaultVoiceChannelId: string | null;
  currentVoiceChannelId: string | null;
  voiceChannels: DashboardVoiceChannel[];
}

export interface DashboardMember {
  id: string;
  displayName: string;
  avatar: string;
  selfMute: boolean;
  serverMute: boolean;
}

export interface DashboardSettings {
  duckingEnabled: boolean;
  duckingLevel: number;
  duckingDelay: number;
  duckingFade: number;
  broadcastMode: 'everyone' | 'personal';
  playbackSpeed: string;
  defaultVoiceChannelId: string | null;
  mixEnabled: boolean;
  mixDuration: number;
  mixType: string;
  lufsSyncEnabled: boolean;
  lufsSyncTarget: number;
  importAudioQuality: string;
  importVideoQuality: string;
  addTarget: string;
  importFormat: string;
  presenceDepartureDelay: number;
}

/** L'état complet d'un serveur Discord : `WebServer.getState`. */
export interface DashboardState extends PlaybackPosition {
  guildId: string;
  selectedVoiceChannelId: string | null;
  guilds: DashboardGuild[];
  currentTrack: DashboardTrack | null;
  isTransitioning: boolean;
  repeatMode: number;
  volume: number;
  settings: DashboardSettings;
  queue: DashboardTrack[];
  history: DashboardTrack[];
  playlists: DashboardPlaylist[];
  startupFadein: { durationMs: number } | null;
  activePlaybackSource: string;
  playlistCurrentIndex: number;
  loopPlaylist: boolean;
  shuffle: boolean;
  speakers: string[];
  ignoredVoiceUsers: string[];
  members: DashboardMember[];
  botStats: BotStats;
}

/** Une personne du tableau de bord : le maître, ou un invité. */
export interface DashboardIdentity {
  userId: string | null;
  displayName: string;
  avatar: string | null;
}

export interface KnownGuest {
  userId: string;
  displayName: string;
  avatar: string | null;
  lastSeenAt: number;
  firstSeenAt: number;
  online: boolean;
}

export interface PendingGuest {
  userId: string;
  displayName: string;
  avatar: string | null;
  since: number;
}

export type Rights = Record<string, boolean>;

/** Ce que la fenêtre de partage montre au maître. */
export interface Sharing {
  oauthReady: boolean;
  publicUrl: string;
  callbackUrl: string;
  grants: Record<string, Rights>;
  knownUsers: KnownGuest[];
  pending: PendingGuest[];
  admitted: string[];
  /** Invité → droit → date de la demande. */
  requests: Record<string, Record<string, number>>;
  mutedRequests: string[];
  catalogue: {
    groups: string[];
    actions: Record<string, string[]>;
    presets: Record<string, string[]>;
  };
}

/** Ce qui dépend de celui qui regarde : `WebServer._shareStateFor`. */
export type ShareState =
  | { role: 'master'; identity: DashboardIdentity; holdsToken: boolean; permissions: Rights; sharing: Sharing }
  | {
      role: 'guest';
      identity: DashboardIdentity;
      permissions: Rights;
      rightRequests: string[];
      requestsMuted: boolean;
    };

/** L'état envoyé à un tableau de bord. `pilot` et les droits manquent d'une mise à jour qui ne les change pas. */
export type ClientState = DashboardState & Partial<ShareState> & { pilot?: boolean };

/** Un message du bot : une clé de traduction, son texte de repli et ses valeurs. */
export interface ServerNotice {
  message: string;
  key?: string | null;
  vars?: Record<string, string | number> | null;
  failure?: boolean;
  at?: string;
  version?: string;
  details?: string;
}

export interface PreloadDownload {
  url: string;
  progress: number;
  requalify: boolean;
}

/** Les définitions et le débit que porte réellement une source. */
export interface TrackFormats {
  url: string;
  known: boolean;
  local?: boolean;
  heights: number[];
  audioKbps: number | null;
}

export interface BotStatus {
  status: 'starting' | 'ready' | 'restarting' | 'shutting_down';
  fadeoutEnabled?: boolean;
  fadeoutDuration?: number;
}

/** L'état du partage par tunnel : `cloudflare.inspect` et de quoi le déclarer chez Discord. */
export interface TunnelState {
  step: string;
  mode: string;
  publicUrl?: string | null;
  detail?: string | null;
  installer?: { url: string; direct: boolean };
  redirectUri: string;
  clientId: string;
  relay: boolean;
  error: string | null;
}

/** Une ligne du journal, telle que la fenêtre de l'interface la montre. */
export interface LogLine {
  timestamp: string;
  level: string;
  text: string;
}

/** Un champ de la section « Configuration ». Un secret ne dit que s'il est rempli (`set`). */
export interface ConfigField {
  key: string;
  group: string;
  /** Absent : du texte. */
  kind?: string;
  /** Ne se change que devant la machine du bot. */
  local: boolean;
  required: boolean;
  options?: string[];
  min?: number;
  max?: number;
  placeholder?: string;
  set?: boolean;
  value?: string;
}

export interface BotConfigState {
  fields: ConfigField[];
  fromThisMachine: boolean;
  restartNeeded: boolean;
  file: string;
  /** Réponse à un enregistrement : ce qui a été écrit, ou refusé champ par champ. */
  result?: { ok: boolean; errors: Record<string, string>; saved: string[]; detail?: string };
}

/** Réponse à une action du maître sur le partage. */
export interface ShareResult {
  ok: boolean;
  reason: string | null;
  channelName?: string;
  userId?: string;
  permissions?: Rights;
  action?: string;
  granted?: boolean;
  muted?: boolean;
}

/** Échantillon de mémoire : date, puis rss, tas utilisé et tas réservé, en octets. */
export type MemorySample = [at: number, rss: number, heapUsed: number, heapTotal: number];

export interface RightRequest {
  userId: string;
  displayName: string;
  avatar: string | null;
  action: string;
}

/** Tout ce que le bot peut dire au tableau de bord. */
export type ServerMessage =
  | { type: 'state'; data: ClientState }
  | { type: 'progress'; data: PlaybackPosition & { botStats?: BotStats } }
  | { type: 'speakers'; data: { speakers: string[] } }
  | { type: 'memory'; data: { samples: MemorySample[] } }
  | { type: 'preloadProgress'; data: { downloads: PreloadDownload[] } }
  | { type: 'status'; data: BotStatus }
  | { type: 'error'; data: ServerNotice }
  | { type: 'log'; data: LogLine }
  | { type: 'logsHistory'; data: LogLine[] }
  | { type: 'trackFormats'; data: TrackFormats }
  | { type: 'tunnelState'; data: TunnelState }
  | { type: 'configState'; data: BotConfigState }
  | { type: 'permissionDenied'; data: { action: string; right: string | null } }
  | { type: 'controlRevoked'; data: object }
  | { type: 'shareResult'; data: ShareResult }
  | { type: 'rightRequestResult'; data: { action: string; ok: boolean; reason: string | null } }
  | { type: 'rightRequestAnswered'; data: { action: string; granted: boolean } }
  | { type: 'rightRequested'; data: RightRequest };
