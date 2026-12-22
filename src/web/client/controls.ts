/**
 * controls — Les commandes de lecture que app.ts met à la disposition des
 * autres modules.
 *
 * app.ts est évalué en dernier : importé par un autre module, il s'exécuterait
 * avant que la page soit en place. Il dépose donc ici ce qu'il fournit, et une
 * commande peut manquer tant que la page se charge.
 */
import type { ThemePole } from './theme';

export interface Controls {
  /** Progression des deux morceaux d'un enchaînement mix, ou `null`. */
  mixTransitionState(): MixTransitionState | null;
  /** Position entendue en ms, ou `null` si l'élément audio ne la tient pas. */
  heardPositionMs(): number | null;
  applyThemeAppearance(theme: ThemePole): void;
  /** Redessine l'interface à partir de l'état déjà en mémoire. */
  refreshInterface(): void;
  setVolume(volume: number): void;
  adjustVolumeRelative(delta: number): void;
  togglePlayPause(): void;
  seekRelative(deltaMs: number): void;
  seekPercent(percent: number): void;
}

export interface TrackProgress {
  url: string | null;
  /** De 0 à 1. */
  ratio: number;
}

export interface MixTransitionState {
  outgoing: TrackProgress | null;
  incoming: TrackProgress | null;
}

export const controls: Partial<Controls> = {};
