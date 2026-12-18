/**
 * Quel bot lancer, d'où, et avec quel Node.
 *
 * Trois provenances, dans l'ordre :
 *
 *  1. **un dossier choisi** — `IMP_BOT_ROOT`, ou le dossier retenu dans
 *     l'assistant (« Utiliser une installation existante ») : un clone du
 *     dépôt, avec son `.env`, ses `data/` et ses `node_modules`. Il est lancé
 *     tel quel, depuis son propre dossier ;
 *  2. **le bot livré** — dans le dossier du programme (`resources/bot`), mis à
 *     jour avec l'application. Il tourne dans le dossier des données légères,
 *     et ses données lourdes vont dans `IMP_HEAVY_DIR` ;
 *  3. **le dépôt de développement** — en `electron-vite dev`, le dépôt dont
 *     l'application est issue.
 *
 * Le bot livré tourne avec le Node d'Electron (`ELECTRON_RUN_AS_NODE`) : plus
 * de Node à télécharger à part. Ses modules natifs sont en Node-API, donc
 * indépendants de la version de Node.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';

export type Origin = 'chosen' | 'packaged' | 'development';

export interface NodeCommand {
  command: string;
  /** Variables à ajouter pour que la commande se comporte en Node. */
  env: Record<string, string>;
}

export interface Layout {
  origin: Origin;
  /** Dossier qui porte `src/index.js` (bot livré) ou `src/index.ts` (clone). */
  codeRoot: string;
  /** Répertoire de travail du bot : `.env` et `data/`. */
  workDir: string;
  /** Dossier des données lourdes, ou `null` pour les laisser sous `data/`. */
  heavyDir: string | null;
  /** Dossier du journal, commun au bot et à l'application (voir journal.ts). */
  logDir: string;
  node: NodeCommand;
}

export const envFile = (layout: Layout): string => join(layout.workDir, '.env');
export const logsDir = (layout: Layout): string => layout.logDir;

const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

/**
 * Les arguments de Node qui lancent un script du bot, `index` ou
 * `deploy-commands`.
 *
 * Le bot livré est compilé en JavaScript (`src/index.js`). Un clone porte le
 * source TypeScript (`src/index.ts`), que Node exécute à travers tsx,
 * dépendance du bot. Un clone d'avant la conversion n'a que du JavaScript : il
 * se lance comme avant.
 */
export function scriptArgs(layout: Layout, name: 'index' | 'deploy-commands'): string[] {
  const js = join(layout.codeRoot, 'src', `${name}.js`);
  if (isFile(js)) return [js];
  return ['--import', 'tsx', join(layout.codeRoot, 'src', `${name}.ts`)];
}

/**
 * Ce dossier est-il un bot lançable ? `src/index.js` ou `src/index.ts` et un
 * `package.json` au nom du projet : assez pour écarter un dossier choisi par
 * erreur, sans exiger `node_modules`, que l'application sait installer.
 */
export function isBotRoot(dir: string): boolean {
  try {
    if (!isFile(join(dir, 'src', 'index.js')) && !isFile(join(dir, 'src', 'index.ts'))) return false;
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: unknown };
    return pkg.name === 'interactive-music-player';
  } catch {
    return false;
  }
}

/** Un exécutable du `PATH`, ou `null`. */
export function findInPath(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const dirs = (env.PATH || env.Path || '').split(delimiter).filter(Boolean);
  const names = process.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`, name] : [name];
  for (const dir of dirs) {
    for (const candidate of names) {
      const full = join(dir, candidate);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

/** Le Node d'Electron : l'exécutable de l'application, en mode Node. */
export function electronNode(execPath: string): NodeCommand {
  return { command: execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

export interface ResolveInput {
  /** `IMP_BOT_ROOT`, s'il est posé. */
  forcedRoot: string | null;
  /** Dossier choisi dans l'assistant. */
  chosenRoot: string | null;
  packaged: boolean;
  /** `process.resourcesPath` de l'application empaquetée. */
  resourcesPath: string;
  /** Racine du dépôt, en développement. */
  repoRoot: string;
  execPath: string;
  light: string;
  heavy: string;
  /** Dossier du journal de l'application, que le bot partage. */
  logDir: string;
  systemNode: string | null;
}

export function resolveLayout(input: ResolveInput): Layout {
  const electron = electronNode(input.execPath);
  // Un clone a installé ses `node_modules` avec le Node de la machine : c'est
  // donc lui qu'il faut, quand il existe.
  const preferSystem: NodeCommand = input.systemNode ? { command: input.systemNode, env: {} } : electron;

  if (input.forcedRoot) {
    if (!isBotRoot(input.forcedRoot)) {
      throw new Error(`IMP_BOT_ROOT désigne ${input.forcedRoot}, qui ne contient pas le bot.`);
    }
    return chosen(input.forcedRoot, preferSystem, input.logDir);
  }
  // Un dossier choisi qui a disparu ne bloque pas le démarrage : on retombe
  // sur le bot de l'application.
  if (input.chosenRoot && isBotRoot(input.chosenRoot)) return chosen(input.chosenRoot, preferSystem, input.logDir);

  if (input.packaged) {
    const codeRoot = join(input.resourcesPath, 'bot');
    if (!isBotRoot(codeRoot)) {
      throw new Error("Le bot livré avec l'application est introuvable : réinstallez l'application.");
    }
    return {
      origin: 'packaged',
      codeRoot,
      workDir: input.light,
      heavyDir: input.heavy,
      logDir: input.logDir,
      node: electron,
    };
  }
  if (isBotRoot(input.repoRoot)) {
    return {
      origin: 'development',
      codeRoot: input.repoRoot,
      workDir: input.repoRoot,
      heavyDir: null,
      logDir: input.logDir,
      node: preferSystem,
    };
  }
  throw new Error("Aucun bot à lancer : l'installation semble incomplète. Réinstallez l'application.");
}

function chosen(root: string, node: NodeCommand, logDir: string): Layout {
  return { origin: 'chosen', codeRoot: root, workDir: root, heavyDir: null, logDir, node };
}

/**
 * Environnement du processus du bot.
 *
 * `IMP_SUPERVISOR` : il ne se relance pas lui-même, il sort en 75 (voir
 * src/utils/supervisor.ts). `IMP_PACKAGED` : c'est une version publiée.
 * `AUTO_OPEN_DASHBOARD=false` : le tableau de bord s'ouvre dans l'application,
 * pas dans un onglet.
 */
export function botEnvironment(
  layout: Layout,
  base: NodeJS.ProcessEnv,
  options: { restart: boolean },
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, ...layout.node.env };
  env.AUTO_OPEN_DASHBOARD = 'false';
  env.IMP_SUPERVISOR = 'desktop';
  if (layout.origin === 'packaged') env.IMP_PACKAGED = '1';
  else delete env.IMP_PACKAGED;
  if (layout.heavyDir) env.IMP_HEAVY_DIR = layout.heavyDir;
  env.IMP_LOG_DIR = layout.logDir;
  if (options.restart) env.IMP_RESTART = '1';
  else delete env.IMP_RESTART;
  return env;
}
