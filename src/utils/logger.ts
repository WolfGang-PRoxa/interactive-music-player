/**
 * logger — Journalisation applicative centralisée.
 *
 * Remplace le détournement global de `console` qui vivait dans WebServer :
 * le module web pilotait la journalisation de toute l'application, et le
 * niveau de chaque message était deviné en cherchant des sous-chaînes dans le
 * texte (« ATTENTION » dans une phrase française classait le log en
 * avertissement). Ici, le niveau est décidé au point d'appel.
 *
 * Le logger est autonome : il n'a aucune dépendance vers le serveur web, qui
 * s'y abonne pour retransmettre les entrées au tableau de bord.
 *
 * Sur disque, il écrit le journal du standard des applications de l'auteur
 * (voir logCore.ts) : `interactive-music-player.log` en rotation, une ligne
 * datée par entrée avec son niveau et la version, secrets masqués. Le masquage
 * vaut aussi pour le terminal du tableau de bord : un jeton n'y paraît jamais.
 */

import os from 'os';
import * as core from './logCore';

/** Sévérités comparables. `success` est un `info` distingué à l'affichage. */
const SEVERITY: Record<string, number> = {
  debug: 10,
  info: 20,
  success: 20,
  warn: 30,
  error: 40,
};

/** Taille de l'historique conservé pour les clients qui se connectent. */
const HISTORY_SIZE = 200;

/** Délai de regroupement des écritures fichier. */
const FLUSH_INTERVAL_MS = 250;

/** Nombre d'entrées au-delà duquel on écrit sans attendre le minuteur. */
const FLUSH_THRESHOLD = 64;

/**
 * Met un argument en forme pour l'affichage.
 * Les erreurs conservent leur pile : l'ancien JSON.stringify les réduisait à
 * « {} », ce qui rendait le tableau de bord inutilisable pour diagnostiquer.
 */
const formatArg = core.describe;

/** Une entrée du journal, telle que la reçoit le tableau de bord. */
export interface LogEntry {
  timestamp: string;
  level: string;
  text: string;
}

type Level = 'debug' | 'info' | 'success' | 'warn' | 'error';

class Logger {
  minSeverity: number;
  history: LogEntry[];
  subscribers: Set<(entry: LogEntry) => void>;
  file: core.LogFile | null;
  version: string;
  scope: string;
  echo: boolean;
  home: string;
  secrets: string[];
  buffer: string[];
  flushTimer: NodeJS.Timeout | null;
  _onExit: () => void;

  constructor() {
    this.minSeverity = SEVERITY.debug;
    this.history = [];
    this.subscribers = new Set();

    /** Fichier en rotation (logCore), ou `null` tant que configure() n'a pas été appelé. */
    this.file = null;
    this.version = '?';
    this.scope = 'bot';
    /** Sous l'application de bureau, personne ne lit la sortie standard : elle se tait. */
    this.echo = true;
    this.home = os.homedir();
    this.secrets = core.secretsFromEnv();

    this.buffer = [];
    this.flushTimer = null;
    this._onExit = () => this.flush();
    process.on('exit', this._onExit);
  }

  /**
   * Prépare la journalisation sur disque et le seuil de verbosité.
   * Sans appel à configure(), le logger n'écrit que sur la sortie standard.
   *
   * @param options.dir - Dossier des journaux
   * @param options.level - Seuil : debug | info | warn | error
   * @param options.version - Version écrite sur chaque ligne
   * @param options.echo - Recopier aussi sur la sortie standard
   */
  configure({ dir, level, version, echo }: { dir?: string; level?: string; version?: string; echo?: boolean } = {}) {
    if (level && SEVERITY[level] !== undefined) {
      this.minSeverity = SEVERITY[level];
    }
    if (version) this.version = String(version);
    if (typeof echo === 'boolean') this.echo = echo;
    // Les secrets du .env sont connus maintenant : dotenv est passé.
    this.secrets = core.secretsFromEnv();
    if (!dir) return;

    this.file = core.createLogFile({ dir });
    const removed = core.removeLegacyLogs(dir);
    this.info(
      `[Logger] Interactive Music Player ${this.version} — ${os.type()} ${os.release()} ${process.arch}, ` +
        `Node ${process.versions.node}${process.versions.electron ? `, Electron ${process.versions.electron}` : ''}`,
    );
    if (removed > 0) this.info(`[Logger] ${removed} log file(s) from older versions deleted.`);
  }

  /** Ajoute une valeur à masquer : un jeton lu ailleurs que dans l'environnement. */
  addSecret(value: unknown): void {
    if (typeof value === 'string' && value.trim().length >= 8) this.secrets.push(value.trim());
  }

  /** Retire jetons, mots de passe et dossier personnel d'un texte. */
  redact(text: string): string {
    return core.redact(text, { home: this.home, secrets: this.secrets });
  }

  /** Chemin du journal courant, ou `null`. */
  getFile(): string | null {
    return this.file ? this.file.file : null;
  }

  /** Les `count` dernières lignes du fichier (déjà sans secrets). */
  tail(count = 50): string[] {
    this.flush();
    return this.file ? this.file.tail(count).map((line) => this.redact(line)) : [];
  }

  /**
   * S'abonne au flux d'entrées. Utilisé par le serveur web pour retransmettre
   * les journaux au tableau de bord.
   * @returns Fonction de désabonnement
   */
  subscribe(listener: (entry: LogEntry) => void): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  /** Historique récent, pour un client qui vient de se connecter. */
  getHistory(): LogEntry[] {
    return this.history.slice();
  }

  _write(level: Level, args: unknown[]): LogEntry | undefined {
    if (SEVERITY[level] < this.minSeverity) return;

    const now = new Date();
    const text = this.redact(args.map(formatArg).join(' '));
    const entry: LogEntry = {
      timestamp: now.toLocaleTimeString('fr-FR', { hour12: false }),
      level: level.toUpperCase(),
      text,
    };

    // Sortie terminal — process.stdout directement, pour rester indépendant
    // de `console` et de tout détournement éventuel.
    if (this.echo) {
      const stream = SEVERITY[level] >= SEVERITY.warn ? process.stderr : process.stdout;
      stream.write(text + '\n');
    }

    this.history.push(entry);
    if (this.history.length > HISTORY_SIZE) this.history.shift();

    for (const listener of this.subscribers) {
      try {
        listener(entry);
      } catch (e) {
        process.stderr.write(`[Logger] Subscriber threw: ${(e as Error).message}\n`);
      }
    }

    if (this.file) {
      this.buffer.push(core.formatLine({ date: now, level, version: this.version, scope: this.scope, message: text }));
      this._scheduleFlush();
    }

    return entry;
  }

  _scheduleFlush() {
    if (this.buffer.length >= FLUSH_THRESHOLD) {
      this.flush();
      return;
    }
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, FLUSH_INTERVAL_MS);
    if (typeof this.flushTimer.unref === 'function') this.flushTimer.unref();
  }

  /**
   * Écrit immédiatement les lignes en attente.
   * Appelée à l'arrêt du process, y compris via process.exit().
   */
  flush() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.buffer.length === 0 || !this.file) return;

    const chunk = this.buffer.join('');
    this.buffer.length = 0;
    this.file.write(chunk);
  }

  debug(...args: unknown[]): LogEntry | undefined {
    return this._write('debug', args);
  }
  info(...args: unknown[]): LogEntry | undefined {
    return this._write('info', args);
  }
  success(...args: unknown[]): LogEntry | undefined {
    return this._write('success', args);
  }
  warn(...args: unknown[]): LogEntry | undefined {
    return this._write('warn', args);
  }
  error(...args: unknown[]): LogEntry | undefined {
    return this._write('error', args);
  }
}

const logger = new Logger();
export default logger;
export { Logger, SEVERITY };
