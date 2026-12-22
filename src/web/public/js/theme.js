/**
 * theme — Le thème choisi : selon le système, clair ou sombre.
 *
 * ## Le choix et ce qui s'affiche
 *
 * Le choix a trois valeurs, `system` par défaut ; ce qui s'affiche n'en a que
 * deux, posées dans `data-theme` sur `<html>`. En `system`, la page suit
 * Windows (ou le téléphone) et change avec lui, sans rechargement.
 *
 * Le bouton jour/nuit et son réglage fin (js/themeBlend.js) restent : s'en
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
(function () {
  'use strict';

  window.MusicPlayer = window.MusicPlayer || {};

  const STORE_KEY = 'appTheme';
  /** Le réglage fin, tenu par js/themeBlend.js : 0 la nuit, 100 le jour. */
  const BLEND_KEY = 'appThemeBlend';
  const CHOICES = ['system', 'light', 'dark'];

  const root = document.documentElement;
  const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: light)') : null;
  const listeners = new Set();

  /** Choix retenu pour la session quand le stockage est refusé. */
  let sessionChoice = null;

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function storedChoice() {
    const stored = read(STORE_KEY) || sessionChoice;
    return CHOICES.includes(stored) ? stored : 'system';
  }

  /** Le pôle du réglage fin, ou `null` s'il n'y en a pas. */
  function blendPole() {
    const raw = read(BLEND_KEY);
    if (raw === null || !Number.isFinite(Number(raw))) return null;
    return Number(raw) >= 50 ? 'light' : 'dark';
  }

  /** Le choix en vigueur, réglage fin compris : il vaut alors son pôle. */
  function getChoice() {
    return blendPole() || storedChoice();
  }

  function resolve() {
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
    if (typeof window.MusicPlayer.applyThemeAppearance === 'function') {
      window.MusicPlayer.applyThemeAppearance(resolve());
    }
    listeners.forEach((fn) => fn(getChoice()));
  }

  window.MusicPlayer.theme = {
    CHOICES,
    getChoice,
    resolve,

    /**
     * Choisit un thème et le retient. Le réglage fin s'efface : on a demandé
     * un thème, on l'obtient franc.
     * @param {'system'|'light'|'dark'} choice
     * @returns {boolean} false si la valeur n'est pas reconnue
     */
    set(choice) {
      if (!CHOICES.includes(choice)) return false;
      sessionChoice = choice;
      try {
        localStorage.setItem(STORE_KEY, choice);
        localStorage.removeItem(BLEND_KEY);
      } catch (e) {
        // Le thème reste appliqué pour la session, simplement pas retenu.
      }
      apply();
      if (typeof window.MusicPlayer.clearThemeBlend === 'function') window.MusicPlayer.clearThemeBlend();
      tellWindow();
      return true;
    },

    /** Le réglage fin vient de changer (js/themeBlend.js). */
    blendChanged() {
      listeners.forEach((fn) => fn(getChoice()));
      tellWindow();
    },

    /** S'abonne aux changements de choix ou de thème affiché. */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  if (media && typeof media.addEventListener === 'function') {
    media.addEventListener('change', () => {
      if (getChoice() === 'system') apply();
    });
  }

  root.setAttribute('data-theme', resolve());
  tellWindow();
})();
