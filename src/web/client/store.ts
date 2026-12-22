/**
 * store — Ce que plusieurs modules lisent et remplacent.
 *
 * Un `import` ne se réaffecte pas : ces valeurs vivent donc dans un objet.
 */
import type { CustomSelect } from './customSelect';
import type { DragData, PageState } from './types';

export interface Store {
  /** Dernier état reçu. Avant le premier message, seulement de quoi dessiner une page vide. */
  state: PageState;
  currentGuildId: string | null;
  customBroadcastSelect: CustomSelect | null;
  customSourceSelect: CustomSelect | null;
  /** L'élément audio qui joue : la page en a deux, pour enchaîner sans coupure. */
  activeAudio: HTMLAudioElement | null;
  activeDragData: DragData | null;
  currentProgressRatio: number | undefined;
  currentSpeed: string;
  isVideoUserInteracting: boolean;
  isSpeedPadDragging: boolean;
  /** Le bot finit de démarrer : voir websocket.ts. */
  botStarting: boolean;
  socket: WebSocket | null;
}

export const store: Store = {
  state: {
    currentTrack: null,
    progress: null,
    isPlaying: false,
    isPaused: false,
    volume: 70,
    settings: {
      duckingEnabled: true,
      duckingLevel: 20,
      duckingDelay: 800,
      duckingFade: 200,
      broadcastMode: 'everyone',
    },
    queue: [],
    speakers: [],
    members: [],
    playlists: [],
    activePlaybackSource: 'queue',
    playlistCurrentIndex: 0,
  } as unknown as PageState,
  currentGuildId: null,
  customBroadcastSelect: null,
  customSourceSelect: null,
  activeAudio: null,
  activeDragData: null,
  currentProgressRatio: undefined,
  currentSpeed: '1.00',
  isVideoUserInteracting: false,
  isSpeedPadDragging: false,
  botStarting: false,
  socket: null,
};
