/**
 * types — Les formes que plusieurs modules de la page se passent.
 *
 * Ce que le bot envoie est décrit à part, dans src/types/dashboard.ts, que les
 * deux côtés partagent.
 */
import type {
  DashboardIdentity,
  DashboardState,
  Rights,
  ServerMessage as WireMessage,
  Sharing,
} from '../../types/dashboard';

/** L'état reçu, avec ce qui dépend de celui qui regarde : le maître, ou un invité. */
export interface PageState extends DashboardState {
  role?: 'master' | 'guest';
  identity?: DashboardIdentity;
  holdsToken?: boolean;
  permissions?: Rights;
  /** Maître seulement. */
  sharing?: Sharing;
  /** Invité seulement : ses demandes de droits en attente. */
  rightRequests?: string[];
  requestsMuted?: boolean;
  /** Cette page est celle dont la position fait foi. */
  pilot?: boolean;
}

export type ServerMessage = Exclude<WireMessage, { type: 'state' }> | { type: 'state'; data: PageState };

/** Ce que la page demande au bot. Chaque action vérifie elle-même ses données (src/web/websocket). */
export interface ClientMessage {
  type: string;
  guildId?: string | null;
  data?: Record<string, unknown>;
}

/** Ce qu'une ligne de liste emporte pendant un glisser-déposer. */
export interface DragData {
  source: string;
  sourceContainerId?: string;
  playlistId?: string;
  fromIndex?: number;
  isTransition?: boolean;
  url?: string | null;
  title?: string;
  author?: string | null;
  duration?: string;
  thumbnail?: string | null;
}

/** La ligne d'où l'on ouvre un menu : `container` vaut `queue` ou l'identifiant d'une playlist. */
export interface TrackContext {
  container: string;
  index: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Identifiant d'une minuterie, `undefined` quand aucune ne court. */
export type Timer = number | undefined;
