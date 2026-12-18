/**
 * relocate — Retrouve les fichiers importés après un déplacement du dossier
 * des fichiers.
 *
 * Les playlists, la file et l'état de lecture retiennent les pistes importées
 * par leur chemin absolu (`…\uploads\3f2a9b1c4d5e-titre.mp3`). Quand le
 * dossier des fichiers change de place — déplacé depuis les réglages de
 * l'application de bureau, ou repris d'une version précédente —, ces chemins
 * désignent un dossier qui n'existe plus.
 *
 * Au chargement, chaque chemin d'un fichier absent dont le dossier s'appelle
 * `uploads`, `downloads` ou `cache` est cherché sous le même nom dans le
 * dossier actuel (voir dataDirs) ; trouvé, il est réécrit. Rien d'autre ne
 * change : un chemin qui existe, une adresse, un fichier introuvable restent
 * tels quels.
 */

import fs from 'fs';
import path from 'path';
import * as dataDirs from './dataDirs';

/** Le dossier actuel de chaque sorte de fichier. */
type Dirs = { uploads: string; downloads: string; cache: string };

function currentDirs(env: NodeJS.ProcessEnv = process.env): Dirs {
  return {
    uploads: dataDirs.uploadsDir(env),
    downloads: dataDirs.downloadsDir(env),
    cache: dataDirs.cacheDir(env),
  };
}

/** Un chemin absolu, Windows ou POSIX, et pas une adresse. */
function looksLikePath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 4 || value.length > 1024) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return false;
  return path.win32.isAbsolute(value) || path.posix.isAbsolute(value);
}

/**
 * Le nouveau chemin d'un fichier déplacé, ou `null`.
 */
function relocatedPath(value: string, dirs: Dirs, exists: (p: string) => boolean = fs.existsSync): string | null {
  if (!looksLikePath(value)) return null;
  // Séparateurs des deux systèmes : un chemin écrit sous Windows se lit aussi ici.
  const parts = value.split(/[\\/]+/);
  const name = parts[parts.length - 1];
  const folder = parts[parts.length - 2];
  if (!name || !Object.prototype.hasOwnProperty.call(dirs, folder)) return null;
  if (exists(value)) return null;
  const candidate = path.join(dirs[folder as keyof Dirs], name);
  return candidate !== value && exists(candidate) ? candidate : null;
}

/**
 * Réécrit, en place, les chemins des fichiers déplacés dans une donnée JSON.
 *
 * @returns Chemins réécrits
 */
function relocateMovedFiles(
  data: unknown,
  { dirs = currentDirs(), exists = fs.existsSync }: { dirs?: Dirs; exists?: (p: string) => boolean } = {},
): number {
  let count = 0;
  const seen = new Set<object>();
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    const record = node as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const value = record[key];
      if (typeof value === 'string') {
        const moved = relocatedPath(value, dirs, exists);
        if (moved) {
          record[key] = moved;
          count++;
        }
      } else if (value && typeof value === 'object') {
        visit(value);
      }
    }
  };
  visit(data);
  return count;
}

export { relocatedPath, relocateMovedFiles };
