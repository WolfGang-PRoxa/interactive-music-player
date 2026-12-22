/**
 * Reprise des données de la 0.0.7 (application Tauri).
 *
 * La 0.0.7 gardait tout dans un seul dossier,
 * `%LOCALAPPDATA%\com.wolfgangproxa.interactive-music-player` :
 *
 *  - `bot\.env` et `bot\data\` : la configuration et les données du bot ;
 *  - `bot\src`, `bot\node_modules`, `bot\versions\`, `runtime\` : le code
 *    déployé, Node et les versions téléchargées, qui ne servent plus ;
 *  - `settings.json` : le dossier choisi dans l'assistant (`botRoot`).
 *
 * La reprise ne perd rien, même interrompue :
 *
 *  1. les données légères sont **copiées** vers le dossier léger, puis
 *     vérifiées (mêmes fichiers, mêmes tailles) ; rien n'est jamais écrasé ;
 *  2. les données lourdes (`cache`, `uploads`, `downloads`) sont **déplacées**
 *     vers le dossier lourd : sur le même disque, c'est un simple renommage,
 *     qui ne peut pas laisser de copie à moitié faite ; ailleurs, elles sont
 *     copiées et vérifiées comme les autres ;
 *  3. un marqueur est écrit : la reprise ne se refait plus ;
 *  4. seulement alors, le code devenu inutile est supprimé.
 *
 * L'ancien `.env` et l'ancien `data\` restent en place comme sauvegarde,
 * jusqu'à ce que l'utilisateur les supprime (`removeLegacyCopy`).
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';

export const MARKER = 'migrated-from-0.0.7';

/** Les dossiers de `data\` qui vont dans le dossier lourd. */
export const HEAVY_ENTRIES = ['cache', 'uploads', 'downloads'];

/** Ce qui se reconstruit, et part une fois la reprise terminée. */
export const REBUILDABLE = [join('bot', 'src'), join('bot', 'node_modules'), join('bot', 'versions'), 'runtime'];

export interface MigrationFolders {
  legacy: string;
  light: string;
  heavy: string;
}

export interface MigrationReport {
  /** Fichiers copiés ou déplacés. */
  files: number;
  bytes: number;
  /** Fichiers déjà présents à l'arrivée, laissés tels quels. */
  kept: number;
  /** Ce que le ménage n'a pas pu supprimer (fichier verrouillé, par exemple). */
  leftovers: string[];
}

const legacyBot = (f: MigrationFolders): string => join(f.legacy, 'bot');

/** La 0.0.7 a-t-elle laissé des données à reprendre ? */
export function needsMigration(f: MigrationFolders): boolean {
  if (existsSync(join(f.light, MARKER))) return false;
  const bot = legacyBot(f);
  return existsSync(join(bot, '.env')) || existsSync(join(bot, 'data'));
}

/** Le dossier choisi dans l'assistant de la 0.0.7, s'il y en avait un. */
export function legacyBotRoot(legacy: string): string | null {
  try {
    const settings = JSON.parse(readFileSync(join(legacy, 'settings.json'), 'utf8')) as { botRoot?: unknown };
    return typeof settings.botRoot === 'string' && settings.botRoot.trim() ? settings.botRoot : null;
  } catch {
    return null;
  }
}

/** Tous les fichiers sous un dossier, en chemins relatifs. */
export function walk(dir: string, base = dir): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full, base));
    else if (entry.isFile()) files.push(relative(base, full));
  }
  return files;
}

/** Copie un arbre sans rien écraser ; rend les fichiers copiés et ceux déjà là. */
function copyTree(from: string, to: string, report: MigrationReport): string[] {
  const copied: string[] = [];
  for (const file of walk(from)) {
    const target = join(to, file);
    if (existsSync(target)) {
      report.kept += 1;
      continue;
    }
    mkdirSync(join(target, '..'), { recursive: true });
    copyFileSync(join(from, file), target);
    report.files += 1;
    report.bytes += statSync(target).size;
    copied.push(file);
  }
  return copied;
}

/** Chaque fichier copié est-il arrivé entier ? Lève une erreur lisible sinon. */
export function verify(from: string, to: string, files: string[]): void {
  for (const file of files) {
    const source = statSync(join(from, file)).size;
    let target = -1;
    try {
      target = statSync(join(to, file)).size;
    } catch {
      // absent : compté comme différent
    }
    if (source !== target) throw new Error(`La copie de ${file} est incomplète.`);
  }
}

/** Déplace un dossier lourd ; le copie s'il est sur un autre disque. */
function moveHeavy(from: string, to: string, report: MigrationReport): void {
  if (!existsSync(from)) return;
  if (!existsSync(to)) {
    mkdirSync(join(to, '..'), { recursive: true });
    try {
      const files = walk(from);
      renameSync(from, to);
      report.files += files.length;
      for (const file of files) report.bytes += statSync(join(to, file)).size;
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    }
  }
  verify(from, to, copyTree(from, to, report));
}

/**
 * Reprend les données de la 0.0.7. Sans effet si elles ont déjà été reprises
 * ou s'il n'y en a pas.
 */
export function migrate(f: MigrationFolders, progress: (caption: string) => void = () => {}): MigrationReport | null {
  if (!needsMigration(f)) return null;
  const bot = legacyBot(f);
  const data = join(bot, 'data');
  const report: MigrationReport = { files: 0, bytes: 0, kept: 0, leftovers: [] };

  // 1. Données légères : `.env` et `data\`, hors dossiers lourds.
  progress('Copie des réglages et des playlists…');
  mkdirSync(join(f.light, 'data'), { recursive: true });
  const lightCopied: string[] = [];
  if (existsSync(join(bot, '.env'))) {
    if (existsSync(join(f.light, '.env'))) report.kept += 1;
    else {
      copyFileSync(join(bot, '.env'), join(f.light, '.env'));
      report.files += 1;
      report.bytes += statSync(join(f.light, '.env')).size;
      lightCopied.push('.env');
    }
  }
  const lightEntries = existsSync(data)
    ? readdirSync(data, { withFileTypes: true }).filter((e) => !(e.isDirectory() && HEAVY_ENTRIES.includes(e.name)))
    : [];
  for (const entry of lightEntries) {
    const from = join(data, entry.name);
    const to = join(f.light, 'data', entry.name);
    if (entry.isDirectory()) {
      lightCopied.push(...copyTree(from, to, report).map((file) => join('data', entry.name, file)));
    } else if (entry.isFile()) {
      if (existsSync(to)) report.kept += 1;
      else {
        copyFileSync(from, to);
        report.files += 1;
        report.bytes += statSync(to).size;
        lightCopied.push(join('data', entry.name));
      }
    }
  }
  progress('Vérification de la copie…');
  verify(bot, f.light, lightCopied);

  // 2. Données lourdes.
  for (const name of HEAVY_ENTRIES) {
    progress(`Déplacement de ${name}…`);
    moveHeavy(join(data, name), join(f.heavy, name), report);
  }

  // 3. Marqueur : à partir d'ici, la reprise est acquise.
  writeFileSync(
    join(f.light, MARKER),
    `${JSON.stringify({ from: f.legacy, at: new Date().toISOString(), files: report.files, bytes: report.bytes }, null, 2)}\n`,
  );

  // 4. Ménage de ce qui se reconstruit. Un échec ici ne remet rien en cause.
  progress("Ménage de l'ancienne version…");
  for (const entry of REBUILDABLE) {
    const path = join(f.legacy, entry);
    if (!existsSync(path)) continue;
    try {
      rmSync(path, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      report.leftovers.push(path);
    }
  }
  return report;
}

/** Reste-t-il une ancienne copie à proposer de supprimer ? */
export function hasLegacyCopy(f: MigrationFolders): boolean {
  return existsSync(join(f.light, MARKER)) && existsSync(f.legacy);
}

/**
 * Supprime l'ancien dossier de la 0.0.7, sauvegarde comprise. Refusé tant que
 * la reprise n'est pas terminée : ce serait perdre les seules données.
 */
export function removeLegacyCopy(f: MigrationFolders): void {
  if (!existsSync(join(f.light, MARKER))) {
    throw new Error("Les données de l'ancienne version n'ont pas encore été reprises.");
  }
  rmSync(f.legacy, { recursive: true, force: true, maxRetries: 3 });
}
