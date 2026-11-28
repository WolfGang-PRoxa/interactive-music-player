/**
 * Mises à jour de l'application entière (fenêtre, bot, dépendances), depuis
 * les releases GitHub du projet, par electron-updater.
 *
 * Par défaut, comme le veut le standard : vérification au démarrage puis à
 * intervalle régulier, téléchargement en arrière-plan, installation à la
 * fermeture. Tout se règle dans `desktop.json` (voir settings.ts), depuis le
 * tableau de bord ouvert dans l'application.
 *
 * L'installation immédiate éteint d'abord le bot en douceur (fondu,
 * sauvegarde de l'état de lecture) : c'est l'appelant qui la déclenche, par
 * `onInstall`, une fois le bot arrêté.
 */

import type { UpdateSettings } from './settings';

export type UpdateState =
  /** Rien de fait encore. */
  | 'idle'
  /** Hors application installée : rien à mettre à jour. */
  | 'unavailable'
  | 'checking'
  | 'up-to-date'
  /** Une version existe, pas encore téléchargée (téléchargement automatique coupé). */
  | 'available'
  | 'downloading'
  /** Prête : s'installera à la fermeture, ou tout de suite sur demande. */
  | 'downloaded'
  | 'error';

export interface UpdateStatus {
  state: UpdateState;
  /** Version trouvée ou téléchargée. */
  version?: string;
  percent?: number;
  message?: string;
  /** Dernière vérification réussie, ISO 8601. */
  checkedAt?: string;
}

/** Ce qu'il faut d'electron-updater : son `autoUpdater`, réduit à l'usage. */
export interface UpdaterBackend {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(event: string, listener: (...args: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface ReleaseInfo {
  version: string;
}

export interface UpdaterOptions {
  backend: UpdaterBackend;
  packaged: boolean;
  settings(): UpdateSettings;
  /** Chaque changement d'état : tableau de bord, icône. */
  onStatus(status: UpdateStatus): void;
  /** Une version vient d'être téléchargée : notification. */
  onDownloaded(info: ReleaseInfo): void;
  /**
   * L'utilisateur demande l'installation immédiate : éteindre le bot, puis
   * appeler `install`.
   */
  onInstall(install: () => void): void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  now?: () => Date;
}

/** Message d'erreur lisible : première ligne seulement, sans le détail HTTP. */
export function shortMessage(error: unknown): string {
  const text = String((error as Error)?.message ?? error ?? 'Erreur inconnue');
  if (/\b404\b/.test(text)) return 'aucune version publiée n’a été trouvée sur GitHub.';
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::ERR_/i.test(text)) return 'connexion à GitHub impossible.';
  const firstLine = text.split('\n')[0].trim();
  return firstLine.length > 160 ? `${firstLine.slice(0, 157)}…` : firstLine;
}

export class Updater {
  private status: UpdateStatus = { state: 'idle' };
  private timer: unknown = null;
  private wired = false;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly now: () => Date;

  constructor(private readonly options: UpdaterOptions) {
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as NodeJS.Timeout));
    this.now = options.now ?? (() => new Date());
  }

  getStatus(): UpdateStatus {
    return { ...this.status };
  }

  private emit(status: UpdateStatus): void {
    this.status = { checkedAt: this.status.checkedAt, ...status };
    this.options.onStatus(this.getStatus());
  }

  private wire(): void {
    if (this.wired) return;
    this.wired = true;
    const b = this.options.backend;
    b.on('checking-for-update', () => this.emit({ state: 'checking' }));
    b.on('update-available', (info: ReleaseInfo) => {
      // Téléchargement automatique : l'état passe aussitôt à « downloading ».
      this.emit({ state: 'available', version: info.version, checkedAt: this.now().toISOString() });
    });
    b.on('update-not-available', () => this.emit({ state: 'up-to-date', checkedAt: this.now().toISOString() }));
    b.on('download-progress', (progress: { percent: number }) =>
      this.emit({ state: 'downloading', version: this.status.version, percent: Math.round(progress.percent) }),
    );
    b.on('update-downloaded', (info: ReleaseInfo) => {
      this.emit({ state: 'downloaded', version: info.version });
      this.options.onDownloaded(info);
    });
    b.on('error', (error: unknown) => this.emit({ state: 'error', message: shortMessage(error) }));
  }

  /** Applique les réglages au moteur ; à rappeler après chaque changement. */
  private applySettings(): UpdateSettings {
    const s = this.options.settings();
    this.options.backend.autoDownload = s.autoDownload;
    this.options.backend.autoInstallOnAppQuit = s.installOnQuit;
    return s;
  }

  /** Au lancement : première vérification, puis à intervalle. */
  start(): void {
    if (!this.options.packaged) {
      this.emit({ state: 'unavailable', message: 'Les mises à jour ne concernent que l’application installée.' });
      return;
    }
    this.wire();
    this.schedule(true);
  }

  /** Les réglages ont changé : nouvel intervalle, nouveau comportement. */
  settingsChanged(): void {
    if (!this.options.packaged) return;
    this.applySettings();
    this.schedule(false);
  }

  private schedule(checkNow: boolean): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    const s = this.applySettings();
    if (!s.autoCheck) return;
    if (checkNow) void this.check();
    const loop = (): void => {
      void this.check();
      this.timer = this.setTimer(loop, s.intervalHours * 3600_000);
    };
    this.timer = this.setTimer(loop, s.intervalHours * 3600_000);
  }

  /** Cherche une version ; sans effet pendant un téléchargement ou si une version attend déjà. */
  async check(): Promise<UpdateStatus> {
    if (!this.options.packaged) return this.getStatus();
    if (['checking', 'downloading', 'downloaded'].includes(this.status.state)) return this.getStatus();
    this.wire();
    this.applySettings();
    try {
      await this.options.backend.checkForUpdates();
    } catch (err) {
      this.emit({ state: 'error', message: shortMessage(err) });
    }
    return this.getStatus();
  }

  /** Télécharge la version trouvée, quand le téléchargement automatique est coupé. */
  async download(): Promise<void> {
    if (this.status.state !== 'available') return;
    try {
      await this.options.backend.downloadUpdate();
    } catch (err) {
      this.emit({ state: 'error', message: shortMessage(err) });
    }
  }

  /** Redémarre pour installer, après l'extinction du bot. */
  install(): boolean {
    if (this.status.state !== 'downloaded') return false;
    // Installation silencieuse, puis l'application se relance d'elle-même.
    this.options.onInstall(() => this.options.backend.quitAndInstall(true, true));
    return true;
  }

  stop(): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }
}
