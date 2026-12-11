/**
 * Le dossier des fichiers : imports, téléchargements et cache du bot.
 *
 * Par défaut `%LOCALAPPDATA%\Interactive Music Player`, le dossier des données
 * lourdes. Il se déplace depuis les réglages de l'application (un autre
 * disque, un dossier synchronisé) ; le dossier des données légères, lui, reste
 * dans `%APPDATA%` : il porte le `.env` et le jeton du bot.
 *
 * Le déplacement se fait au prochain démarrage du bot, quand plus rien
 * n'écrit dans le dossier, et ne perd rien même interrompu :
 *
 *  1. chaque dossier (`uploads`, `downloads`) est **renommé** s'il reste sur
 *     le même disque — rien ne peut alors rester à moitié fait ; sinon il est
 *     **copié** à côté de sa destination (`.partial`), la copie est vérifiée
 *     (mêmes fichiers, mêmes tailles), puis prend son nom ;
 *  2. au moindre échec, ce qui a été fait est défait et l'ancien dossier reste
 *     en service ;
 *  3. seulement quand tout est en place, les originaux copiés et le cache
 *     (qui se reconstitue) sont supprimés.
 *
 * Les chemins retenus par les playlists sont réécrits par le bot à son
 * démarrage (src/utils/relocate.js).
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** Ce qui se déplace. */
export const MOVED_ENTRIES = ['uploads', 'downloads'];
/** Ce qui se reconstruit : supprimé plutôt que copié. */
export const DROPPED_ENTRIES = ['cache'];

export type TargetProblem = 'same' | 'inside' | 'not_empty' | 'unwritable';

export interface MoveReport {
  files: number;
  bytes: number;
}

const comparable = (path: string, platform: NodeJS.Platform): string => {
  const full = resolve(path);
  return platform === 'win32' ? full.toLowerCase() : full;
};

/** `inner` est-il `outer`, ou dedans ? */
function contains(outer: string, inner: string): boolean {
  const rel = relative(outer, inner);
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(sep) && !/^[A-Za-z]:/.test(rel));
}

/**
 * Ce dossier peut-il recevoir les fichiers ? `null` s'il convient.
 *
 * Il peut contenir autre chose (un dossier « Musique », par exemple), mais pas
 * déjà des imports, des téléchargements ou un cache : rien n'est jamais écrasé.
 */
export function checkTarget(
  current: string,
  target: string,
  platform: NodeJS.Platform = process.platform,
): TargetProblem | null {
  const from = comparable(current, platform);
  const to = comparable(target, platform);
  if (from === to) return 'same';
  if (contains(from, to) || contains(to, from)) return 'inside';
  if ([...MOVED_ENTRIES, ...DROPPED_ENTRIES].some((name) => existsSync(join(target, name)))) return 'not_empty';
  try {
    mkdirSync(target, { recursive: true });
    const probe = join(target, `.imp-write-test-${process.pid}`);
    writeFileSync(probe, '');
    unlinkSync(probe);
  } catch {
    return 'unwritable';
  }
  return null;
}

/** Tous les fichiers sous un dossier, en chemins relatifs. */
function walk(dir: string, base = dir): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full, base));
    else if (entry.isFile()) files.push(relative(base, full));
  }
  return files;
}

function copyVerified(from: string, to: string, report: MoveReport): void {
  const files = walk(from);
  for (const file of files) {
    const target = join(to, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(from, file), target);
  }
  for (const file of files) {
    const size = statSync(join(from, file)).size;
    let copied = -1;
    try {
      copied = statSync(join(to, file)).size;
    } catch {
      // absent : compté comme différent
    }
    if (copied !== size) throw new Error(`The copy of ${file} is incomplete.`);
    report.files += 1;
    report.bytes += size;
  }
}

/**
 * Déplace le dossier des fichiers. Lève une erreur si rien n'a pu se faire :
 * l'ancien dossier est alors intact et reste celui du bot.
 */
export function moveFiles(from: string, to: string, progress: (caption: string) => void = () => {}): MoveReport {
  const report: MoveReport = { files: 0, bytes: 0 };
  mkdirSync(to, { recursive: true });
  const done: Array<{ name: string; how: 'renamed' | 'copied' }> = [];
  try {
    for (const name of MOVED_ENTRIES) {
      const source = join(from, name);
      const target = join(to, name);
      if (!existsSync(source)) continue;
      if (existsSync(target)) throw new Error(`${target} already exists.`);
      progress(`Déplacement de ${name}…`);
      try {
        const files = walk(source);
        renameSync(source, target);
        report.files += files.length;
        done.push({ name, how: 'renamed' });
        continue;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        // Un autre disque (EXDEV), ou un dossier que Windows refuse de
        // renommer d'un bloc : copie vérifiée.
        if (code !== 'EXDEV' && code !== 'EPERM' && code !== 'EACCES') throw err;
      }
      progress(`Copie de ${name}…`);
      const partial = `${target}.partial`;
      rmSync(partial, { recursive: true, force: true });
      try {
        copyVerified(source, partial, report);
        renameSync(partial, target);
      } catch (err) {
        rmSync(partial, { recursive: true, force: true });
        throw err;
      }
      done.push({ name, how: 'copied' });
    }
  } catch (err) {
    // Tout ou rien : ce qui a été renommé revient, ce qui a été copié part.
    for (const { name, how } of done.reverse()) {
      try {
        if (how === 'renamed') renameSync(join(to, name), join(from, name));
        else rmSync(join(to, name), { recursive: true, force: true });
      } catch {
        // l'ancien dossier reste complet pour ce qui a été copié ; un
        // renommage qui ne revient pas laisse les fichiers à la nouvelle place
      }
    }
    throw err;
  }

  // Tout est en place : ménage de l'ancien dossier. Un échec ici ne perd rien.
  progress("Ménage de l'ancien dossier…");
  const leftovers = [...done.filter(({ how }) => how === 'copied').map(({ name }) => name), ...DROPPED_ENTRIES];
  for (const name of leftovers) {
    try {
      rmSync(join(from, name), { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // un fichier verrouillé : l'original reste, la copie est en service
    }
  }
  try {
    rmdirSync(from);
  } catch {
    // pas vide (le dossier par défaut garde le cache de Chromium) : il reste
  }
  return report;
}
