/**
 * desktopBridge — Ce que l'application de bureau offre à la page.
 *
 * Posé par desktop/src/preload/dashboard.ts, et décrit ici parce que la page se
 * charge aussi sans elle, dans un navigateur : `window.impDesktop` n'existe
 * alors pas.
 */
import type { ThemeChoice } from './theme';

export interface UpdateSettings {
  autoCheck: boolean;
  intervalHours: number;
  autoDownload: boolean;
  installOnQuit: boolean;
  showNotes: boolean;
}

export interface UpdateStatus {
  state: 'unavailable' | 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  message?: string;
  checkedAt?: string;
}

export interface DesktopFolders {
  data: string;
  files: string | null;
  isDefault: boolean;
  pending: string | null;
  movable: boolean;
}

export interface DesktopState {
  version: string;
  packaged: boolean;
  updates: UpdateSettings;
  intervals: number[];
  closeToTray: boolean;
  status: UpdateStatus;
  legacyCopy: boolean;
  folders: DesktopFolders;
}

export type ShortcutPlace = 'desktop' | 'menu';

export interface DesktopShortcuts {
  supported: boolean;
  platform: string;
  places: { id: ShortcutPlace; present: boolean; status: string }[];
}

export interface ChoiceResult {
  error: string | null;
  state: DesktopState;
}

/** Chaque demande peut rendre `null` : le processus principal ne répond qu'au tableau de bord. */
export interface DesktopBridge {
  getState(): Promise<DesktopState | null>;
  setUpdates(partial: Partial<UpdateSettings>): Promise<DesktopState | null>;
  setCloseToTray(value: boolean): Promise<DesktopState | null>;
  setTheme(value: ThemeChoice): Promise<unknown>;
  getShortcuts(): Promise<DesktopShortcuts | null>;
  setShortcut(place: ShortcutPlace, enabled: boolean): Promise<{ outcome: string; state: DesktopShortcuts } | null>;
  checkNow(): Promise<unknown>;
  download(): Promise<unknown>;
  install(): Promise<boolean>;
  removeLegacyCopy(): Promise<DesktopState | null>;
  openLog(): Promise<unknown>;
  openFolder(which: 'data' | 'files'): Promise<unknown>;
  chooseFilesFolder(): Promise<ChoiceResult | null>;
  defaultFilesFolder(): Promise<ChoiceResult | null>;
  cancelFilesMove(): Promise<DesktopState | null>;
  restartBot(): Promise<unknown>;
  takePendingNotes(): Promise<string | null>;
  onUpdateStatus(callback: (status: UpdateStatus) => void): void;
}
