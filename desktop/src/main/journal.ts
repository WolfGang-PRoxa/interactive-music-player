/**
 * Le journal de l'application, côté coquille Electron.
 *
 * Un seul fichier pour toute l'application : `logs\interactive-music-player.log`
 * dans le dossier des données légères, en rotation (trois fichiers d'environ
 * 1 Mo). Le bot y écrit ses propres lignes (`[bot]`) ; la coquille y ajoute
 * les siennes (`[app]`, `[window]`) et ce que le processus du bot écrit sur sa
 * sortie (`[node]`) : un module introuvable, une erreur de syntaxe, tout ce
 * qui arrive avant que le journal du bot ne soit ouvert.
 *
 * La mise en forme, la rotation et le masquage des secrets viennent du bot
 * lui-même (`src/utils/logCore.js`), chargé tel quel : les deux processus
 * écrivent ainsi exactement le même format, et une seule liste de secrets à
 * masquer existe.
 */

import { createRequire } from 'node:module';
import { homedir } from 'node:os';

/** Ce que `src/utils/logCore.js` offre, réduit à ce que la coquille utilise. */
export interface LogCore {
  BASE_NAME: string;
  describe(value: unknown): string;
  secretsFromEnv(env: NodeJS.ProcessEnv): string[];
  redact(text: string, options: { home?: string; secrets?: string[] }): string;
  formatLine(entry: { date?: Date; level: string; version: string; scope: string; message: string }): string;
  createLogFile(options: { dir: string }): {
    file: string;
    dir: string;
    write(text: string): boolean;
    tail(count: number): string[];
  };
  removeLegacyLogs(dir: string): number;
}

export type Level = 'info' | 'warn' | 'error';

export interface Journal {
  /** Chemin du fichier courant. */
  readonly file: string;
  info(scope: string, ...args: unknown[]): void;
  warn(scope: string, ...args: unknown[]): void;
  error(scope: string, ...args: unknown[]): void;
  /** Ce qu'un processus écrit sur sa sortie, découpé en lignes (une ligne entamée attend la suite). */
  output(scope: string, stream: 'stdout' | 'stderr', chunk: Buffer | string): void;
  /** Termine une ligne de sortie restée entamée (processus terminé). */
  endOutput(scope: string): void;
  /** Retire les secrets d'un texte, comme le fait l'écriture. */
  redact(text: string): string;
  /** Les dernières lignes du journal, sans secrets. */
  tail(count: number): string[];
}

export interface JournalOptions {
  core: LogCore;
  dir: string;
  version: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
  /** Recopie sur la sortie standard (développement). */
  echo?: boolean;
  /** Secrets connus ailleurs que dans l'environnement : les valeurs du `.env` du bot. */
  secrets?: () => string[];
}

export function createJournal(options: JournalOptions): Journal {
  const { core, dir, version } = options;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const file = core.createLogFile({ dir });
  const pending = new Map<string, string>();

  const redact = (text: string): string => {
    let extra: string[] = [];
    try {
      extra = options.secrets?.() ?? [];
    } catch {
      // .env illisible : les motifs connus restent masqués
    }
    return core.redact(text, { home, secrets: [...core.secretsFromEnv(env), ...extra] });
  };

  function write(level: string, scope: string, message: string): void {
    const line = core.formatLine({ level, version, scope, message: redact(message) });
    if (options.echo) (level === 'info' ? process.stdout : process.stderr).write(line);
    file.write(line);
  }

  const entry =
    (level: Level) =>
    (scope: string, ...args: unknown[]): void =>
      write(level, scope, args.map((arg) => core.describe(arg)).join(' '));

  return {
    file: file.file,
    info: entry('info'),
    warn: entry('warn'),
    error: entry('error'),
    output(scope, stream, chunk) {
      const key = `${scope}:${stream}`;
      const text = (pending.get(key) ?? '') + chunk.toString();
      const lines = text.split(/\r?\n/);
      pending.set(key, lines.pop() ?? '');
      for (const line of lines) {
        if (line.trim()) write(stream === 'stderr' ? 'warn' : 'info', scope, line);
      }
    },
    endOutput(scope) {
      for (const stream of ['stdout', 'stderr'] as const) {
        const key = `${scope}:${stream}`;
        const rest = pending.get(key);
        pending.delete(key);
        if (rest && rest.trim()) write(stream === 'stderr' ? 'warn' : 'info', scope, rest);
      }
    },
    redact,
    tail: (count) => file.tail(count).map(redact),
  };
}

/**
 * Charge un module du bot livré avec l'application (ou du dépôt, en
 * développement) : `src/utils/logCore.js`, `src/web/report.js`.
 */
export function loadBotModule<T>(path: string): T | null {
  try {
    return createRequire(__filename)(path) as T;
  } catch {
    return null;
  }
}

/** Journal de secours quand le cœur est introuvable : la sortie d'erreur, faute de mieux. */
export function fallbackJournal(file: string): Journal {
  const write = (scope: string, args: unknown[]): void => {
    process.stderr.write(`[${scope}] ${args.map(String).join(' ')}\n`);
  };
  return {
    file,
    info: (scope, ...args) => write(scope, args),
    warn: (scope, ...args) => write(scope, args),
    error: (scope, ...args) => write(scope, args),
    output: () => {},
    endOutput: () => {},
    redact: (text) => text,
    tail: () => [],
  };
}
