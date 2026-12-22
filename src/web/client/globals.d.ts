/** Ce que la page reçoit d'ailleurs que de ses modules, et ce qu'elle retient sur ses éléments. */
import type { CustomSelect } from './customSelect';
import type { DesktopBridge } from './desktopBridge';
import type { ImpHead } from './head';

interface LoudnessPanel {
  peak: number | null;
  measured: number | null;
  slider: HTMLInputElement;
  reading: HTMLElement;
  gain: HTMLElement;
  fill: HTMLElement;
  verdict: HTMLElement;
}

declare global {
  interface Window {
    impHead: ImpHead;
    /** Absent d'un navigateur ou d'un téléphone. */
    impDesktop?: DesktopBridge;
    /** Safari. */
    webkitAudioContext?: typeof AudioContext;
    /** WebKit seulement : sert à le reconnaître. */
    GestureEvent?: unknown;
  }

  interface Performance {
    /** Chromium seulement. */
    memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
  }

  /** iOS : la page est lancée depuis l'écran d'accueil. */
  interface Navigator {
    standalone?: boolean;
  }

  /** Plein écran des Safari et Firefox d'avant la norme. */
  interface Document {
    webkitFullscreenElement?: Element | null;
    mozFullScreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void>;
    mozCancelFullScreen?: () => Promise<void>;
    webkitFullscreenEnabled?: boolean;
  }

  interface HTMLElement {
    webkitRequestFullscreen?: () => Promise<void>;
    mozRequestFullScreen?: () => Promise<void>;

    /** Les écouteurs de glisser-déposer sont posés une fois pour toutes. */
    _dragBound?: boolean;
    _bound?: boolean;
    _toastHandler?: ((event: Event) => void) | null;
    /** Ce que l'élément montre déjà : rien n'est redessiné tant que c'est pareil. */
    _signature?: string;
    _lastPlaylistsStateKey?: string | null;
    _lastSelectStateKey?: string | null;
    _lastTracksStateKey?: string | null;
    _lastQueueStructJson?: string | null;
    _dragListenersAttached?: boolean;
    _lastHistoryStructJson?: string | null;
    /** Retour d'un bouton à son dessin de départ. */
    _pulseBack?: number;
    _copyBack?: number;
    _back?: number;
    _sentBack?: number;
    /** Menu flottant : le bouton qui l'a ouvert. */
    _anchor?: HTMLElement | null;
    _hasScrollTracker?: boolean;
    /** Panneau du niveau sonore : ce qu'il mesure, et ce qu'il repeint (qualityMenu.ts). */
    _loudness?: LoudnessPanel;
  }

  interface HTMLSelectElement {
    /** La liste dessinée par-dessus la liste native. */
    _customSelect?: CustomSelect;
    _lastIsVideo?: boolean;
    _lastChannelStructure?: string;
  }

  interface HTMLVideoElement {
    webkitEnterFullscreen?: () => void;
  }

  interface HTMLMediaElement {
    /** Gain de la piste, multiplié au volume : voir loudnessGain.ts. */
    _setLoudnessGain?: (value: number) => void;
    currentTrackUrl?: string | null;
    isMixFadingIn?: boolean;
    isMixFadingOut?: boolean;
    /** Le navigateur a accepté de faire sonner cet élément. */
    playbackGranted?: boolean;
    unlockRefusalReported?: boolean;
    unlockInProgress?: boolean;
    /** La position de départ attend que le fichier dise sa durée. */
    pendingInitialPosition?: boolean;
    mixFadeId?: number;
    reloadAttempts?: number;
    reloadPending?: boolean;
  }
}
