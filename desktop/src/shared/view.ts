/**
 * Ce que la fenêtre d'état affiche : un instantané complet, envoyé à chaque
 * changement. La page ne décide de rien ; elle dessine, et renvoie
 * l'identifiant du bouton cliqué.
 */

export type StepState = 'pending' | 'running' | 'done' | 'warned' | 'failed';
export type Tone = 'muted' | 'warn' | 'error';
export type Screen = 'steps' | 'setup' | 'cards';
export type ActionKind = 'primary' | 'secondary' | 'danger';

export interface Step {
  caption: string;
  state: StepState;
}

export interface Action {
  id: string;
  label: string;
  kind: ActionKind;
}

export interface Footer {
  message: string;
  details: string | null;
  log: string | null;
  tone: Tone;
  actions: Action[];
}

export interface Card {
  id: string;
  title: string;
  detail: string;
  glyph: 'dashboard' | 'browser' | 'restart' | 'shutdown';
  danger: boolean;
}

export interface Setup {
  stage: 1 | 2;
  status: string;
  tone: Tone;
  botName: string;
  busy: boolean;
}

export interface Snapshot {
  screen: Screen;
  headline: string;
  steps: Step[];
  progress: number | null;
  cards: Card[];
  footer: Footer | null;
  setup: Setup;
  root: string;
  chosenRoot: boolean;
  idle: boolean;
}

export const primary = (id: string, label: string): Action => ({ id, label, kind: 'primary' });
export const secondary = (id: string, label: string): Action => ({ id, label, kind: 'secondary' });
export const danger = (id: string, label: string): Action => ({ id, label, kind: 'danger' });

export function defaultSetup(): Setup {
  return { stage: 1, status: 'En attente du jeton. Collez-le ci-dessus.', tone: 'muted', botName: '', busy: false };
}

export function defaultSnapshot(): Snapshot {
  return {
    screen: 'steps',
    headline: 'Démarrage en cours…',
    steps: [],
    progress: null,
    cards: [],
    footer: null,
    setup: defaultSetup(),
    root: '',
    chosenRoot: false,
    idle: false,
  };
}

/** Repart sur une nouvelle séquence d'étapes, toutes en attente. */
export function sequence(snapshot: Snapshot, headline: string, captions: string[]): void {
  snapshot.screen = 'steps';
  snapshot.headline = headline;
  snapshot.steps = captions.map((caption) => ({ caption, state: 'pending' }));
  snapshot.progress = null;
  snapshot.cards = [];
  snapshot.footer = null;
}
