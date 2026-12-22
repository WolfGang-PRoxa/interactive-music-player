/**
 * theme — Le thème choisi : selon le système, clair ou sombre.
 *
 * ## Le choix et ce qui s'affiche
 *
 * Le choix a trois valeurs, `system` par défaut ; ce qui s'affiche n'en a que
 * deux, posées dans `data-theme` sur `<html>`. En `system`, la page suit
 * Windows (ou le téléphone) et change avec lui, sans rechargement.
 *
 * Le bouton jour/nuit et son réglage fin (themeBlend.ts) restent : s'en
 * servir, c'est choisir. Un clic fixe le clair ou le sombre ; un fondu
 * enregistré passe devant le système jusqu'à ce qu'on choisisse à nouveau.
 *
 * Un thème choisi avant l'arrivée de ce réglage est gardé : il était déjà
 * rangé sous la même clé. Qui n'avait jamais touché au bouton n'a rien
 * d'enregistré, et suit donc le système.
 *
 * ## Dans l'application de bureau
 *
 * Le choix est aussi confié à la fenêtre (`impDesktop.setTheme`) : la page
 * d'attente du prochain lancement et la barre de titre s'y accordent.
 *
 * Chargé dans l'en-tête, avant le premier rendu : plus bas, un tableau de bord
 * clair s'afficherait d'abord en sombre.
 */

export type ThemePole = 'light' | 'dark';
export type ThemeChoice = 'system' | ThemePole;

const STORE_KEY = 'appTheme';
/** Le réglage fin, tenu par themeBlend.ts : 0 la nuit, 100 le jour. */
const BLEND_KEY = 'appThemeBlend';
const CHOICES: ThemeChoice[] = ['system', 'light', 'dark'];

const root = document.documentElement;
const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: light)') : null;
const listeners = new Set<(choice: ThemeChoice) => void>();

/** Ce que le tableau de bord repeint quand le thème change ; donné par boot.ts. */
export interface ThemePainter {
  applyAppearance(pole: ThemePole): void;
  clearBlend(): void;
}
let painter: ThemePainter | null = null;

/** Choix retenu pour la session quand le stockage est refusé. */
let sessionChoice: ThemeChoice | null = null;

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}

function storedChoice(): ThemeChoice {
  const stored = read(STORE_KEY) || sessionChoice;
  return CHOICES.find((choice) => choice === stored) || 'system';
}

/** Le pôle du réglage fin, ou `null` s'il n'y en a pas. */
function blendPole(): ThemePole | null {
  const raw = read(BLEND_KEY);
  if (raw === null || !Number.isFinite(Number(raw))) return null;
  return Number(raw) >= 50 ? 'light' : 'dark';
}

/** Le choix en vigueur, réglage fin compris : il vaut alors son pôle. */
function getChoice(): ThemeChoice {
  return blendPole() || storedChoice();
}

function resolve(): ThemePole {
  const choice = getChoice();
  if (choice !== 'system') return choice;
  return media && media.matches ? 'light' : 'dark';
}

/** Accorde la fenêtre de l'application, quand il y en a une. */
function tellWindow() {
  const bridge = window.impDesktop;
  if (!bridge || typeof bridge.setTheme !== 'function') return;
  Promise.resolve(bridge.setTheme(getChoice())).catch(() => {});
}

function apply() {
  root.setAttribute('data-theme', resolve());
  painter?.applyAppearance(resolve());
  listeners.forEach((fn) => fn(getChoice()));
}

export const theme = {
  CHOICES,
  getChoice,
  resolve,

  /**
   * Choisit un thème et le retient. Le réglage fin s'efface : on a demandé
   * un thème, on l'obtient franc.
   * @returns false si la valeur n'est pas reconnue
   */
  set(choice: ThemeChoice) {
    if (!CHOICES.includes(choice)) return false;
    sessionChoice = choice;
    try {
      localStorage.setItem(STORE_KEY, choice);
      localStorage.removeItem(BLEND_KEY);
    } catch (e) {
      // Le thème reste appliqué pour la session, simplement pas retenu.
    }
    apply();
    painter?.clearBlend();
    tellWindow();
    return true;
  },

  /** Le réglage fin vient de changer (themeBlend.ts). */
  blendChanged() {
    listeners.forEach((fn) => fn(getChoice()));
    tellWindow();
  },

  /** Le tableau de bord est chargé : il se repeint désormais avec le thème. */
  paintWith(next: ThemePainter): void {
    painter = next;
  },

  /** S'abonne aux changements de choix ou de thème affiché. */
  onChange(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

/** Branche le module sur la page ; appelé par head.ts. */
export function start(): void {
  if (media && typeof media.addEventListener === 'function') {
    media.addEventListener('change', () => {
      if (getChoice() === 'system') apply();
    });
  }

  root.setAttribute('data-theme', resolve());
  tellWindow();
}
