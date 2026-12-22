/**
 * Réglages de l'application elle-même, distincts du `.env` du bot :
 * `desktop.json`, dans le dossier des données légères.
 *
 * Toutes les options de mise à jour sont activées par défaut, comme le veut le
 * standard ; un fichier absent, illisible ou incomplet retombe sur ces valeurs.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface UpdateSettings {
  /** Vérifier au démarrage, puis toutes les `intervalHours` heures. */
  autoCheck: boolean;
  intervalHours: number;
  /** Télécharger dès qu'une version est trouvée. */
  autoDownload: boolean;
  /** Installer une version téléchargée à la fermeture de l'application. */
  installOnQuit: boolean;
  /** Afficher les nouveautés au premier lancement d'une nouvelle version. */
  showNotes: boolean;
}

export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export const isThemeChoice = (value: unknown): value is ThemeChoice => THEME_CHOICES.includes(value as ThemeChoice);

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface DesktopSettings {
  /** Clone du dépôt lancé jusqu'à la 0.5.0 : ses données sont reprises, puis la valeur effacée (cloneAdoption.ts). */
  botRoot: string | null;
  /**
   * Fermer la fenêtre la cache dans la zone de notification, au lieu de
   * quitter. Désactivé par défaut depuis la 0.6.0 ; une installation plus
   * ancienne a déjà sa valeur dans le fichier, et la garde.
   */
  closeToTray: boolean;
  updates: UpdateSettings;
  /** Thème choisi dans le tableau de bord : la page d'attente et la barre de titre s'y accordent. */
  theme: ThemeChoice;
  /** Dernière version lancée : sert à repérer une mise à jour. */
  lastVersion: string | null;
  /** Version dont les nouveautés restent à montrer dans le tableau de bord. */
  notesPending: string | null;
  /** Position et taille de la fenêtre principale. */
  window: WindowBounds | null;
  /** Dossier des fichiers choisi dans les réglages ; `null` : le dossier par défaut. */
  filesDir: string | null;
  /** Destination d'un déplacement du dossier des fichiers, fait au prochain démarrage du bot. */
  pendingFilesDir: string | null;
}

export const INTERVAL_CHOICES = [1, 3, 6, 12, 24];

export function defaultSettings(): DesktopSettings {
  return {
    botRoot: null,
    closeToTray: false,
    updates: { autoCheck: true, intervalHours: 1, autoDownload: true, installOnQuit: true, showNotes: true },
    theme: 'system',
    lastVersion: null,
    notesPending: null,
    window: null,
    filesDir: null,
    pendingFilesDir: null,
  };
}

function bounds(raw: unknown): WindowBounds | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const [x, y, width, height] = [r.x, r.y, r.width, r.height].map(Number);
  if (![x, y, width, height].every(Number.isFinite) || width < 200 || height < 200) return null;
  return { x, y, width, height, maximized: r.maximized === true };
}

const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
const folder = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

/** Ramène n'importe quoi à des réglages valides. */
export function normalize(raw: unknown): DesktopSettings {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const u = (r.updates && typeof r.updates === 'object' ? r.updates : {}) as Record<string, unknown>;
  const interval = Number(u.intervalHours);
  return {
    botRoot: typeof r.botRoot === 'string' && r.botRoot.trim() ? r.botRoot : null,
    closeToTray: bool(r.closeToTray, base.closeToTray),
    updates: {
      autoCheck: bool(u.autoCheck, base.updates.autoCheck),
      intervalHours: INTERVAL_CHOICES.includes(interval) ? interval : base.updates.intervalHours,
      autoDownload: bool(u.autoDownload, base.updates.autoDownload),
      installOnQuit: bool(u.installOnQuit, base.updates.installOnQuit),
      showNotes: bool(u.showNotes, base.updates.showNotes),
    },
    theme: isThemeChoice(r.theme) ? r.theme : base.theme,
    lastVersion: typeof r.lastVersion === 'string' ? r.lastVersion : null,
    notesPending: typeof r.notesPending === 'string' ? r.notesPending : null,
    window: bounds(r.window),
    filesDir: folder(r.filesDir),
    pendingFilesDir: folder(r.pendingFilesDir),
  };
}

export class SettingsStore {
  private value: DesktopSettings;

  constructor(private readonly file: string) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      // absent ou illisible : valeurs par défaut
    }
    this.value = normalize(raw);
  }

  get(): DesktopSettings {
    return structuredClone(this.value);
  }

  /** Applique une modification et l'écrit aussitôt, d'un bloc. */
  update(change: (settings: DesktopSettings) => void): DesktopSettings {
    const next = this.get();
    change(next);
    this.value = normalize(next);
    mkdirSync(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, `${JSON.stringify(this.value, null, 2)}\n`);
    renameSync(temp, this.file);
    return this.get();
  }
}
