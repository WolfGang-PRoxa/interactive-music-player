/**
 * Formes partagées du serveur web : identité du demandeur, socket du tableau
 * de bord, contexte des handlers WebSocket.
 */

import type { GuildQueue, Player } from 'discord-player';
import type { WebSocket } from 'ws';
import type webServer from '../web/WebServer';

/** Une session Discord ouverte sur le tableau de bord (voir web/sessions.ts). */
export interface Session {
  userId: string;
  username: string;
  displayName: string;
  avatar: string | null;
  createdAt: number;
  lastSeenAt: number;
}

/** Qui est derrière une requête ou une socket (voir web/auth.ts `identify`). */
export interface Identity {
  authorized: boolean;
  master: boolean;
  session: Session | null;
  tokenSource?: string | null;
  /** Socket arrivée sans identité : traitée en invité qui doit se connecter. */
  pendingLogin?: boolean;
  holdsToken?: boolean;
}

/** Droits d'un invité, action par action (voir web/permissions.ts). */
export type Permissions = Record<string, boolean>;

/** Les droits relus à chaque message (voir wsHandler `identityOf`). */
export interface Requester {
  master: boolean;
  userId?: string | null;
  permissions?: Permissions;
}

/** Une socket du tableau de bord, avec ce que le serveur y retient. */
export interface DashboardSocket extends WebSocket {
  identity?: Identity;
  selectedGuildId?: string | null;
  selectedVoiceChannelId?: string | null;
  isAlive?: boolean;
  fromThisMachine?: boolean;
  guildId?: string;
  _memoryBacklogLoggedAt?: number;
  _lastStateSignature?: string | null;
}

/**
 * Ce que le tableau de bord envoie : du JSON venu du navigateur, que chaque
 * handler lit et vérifie champ par champ.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ClientData = Record<string, any>;

/** Un message WebSocket du tableau de bord. */
export interface Payload {
  type: string;
  guildId?: string;
  data?: ClientData;
}

export type WebServer = typeof webServer;

/** Ce que reçoit un handler WebSocket (voir wsHandler `handleMessage`). */
export interface HandlerContext {
  ws: DashboardSocket;
  data: ClientData;
  webServer: WebServer;
  /** Absent seulement pendant le démarrage, pour les messages permis alors. */
  player: Player;
  queue: GuildQueue | null;
  currentGuildId: string;
  dispatch(payload: Payload): Promise<void>;
}

export type Handler = (ctx: HandlerContext) => unknown;

declare module 'http' {
  interface IncomingMessage {
    /** Posée par web/auth.ts `middleware` et au handshake WebSocket. */
    identity?: Identity;
  }
}
