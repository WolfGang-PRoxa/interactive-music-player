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

const fs = require('fs');
const path = require('path');
const dataDirs = require('./dataDirs');

/** Le dossier actuel de chaque sorte de fichier. */
function currentDirs(env) {
  return {
    uploads: dataDirs.uploadsDir(env),
    downloads: dataDirs.downloadsDir(env),
    cache: dataDirs.cacheDir(env),
  };
}

/** Un chemin absolu, Windows ou POSIX, et pas une adresse. */
function looksLikePath(value) {
  if (typeof value !== 'string' || value.length < 4 || value.length > 1024) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return false;
  return path.win32.isAbsolute(value) || path.posix.isAbsolute(value);
}

/**
 * Le nouveau chemin d'un fichier déplacé, ou `null`.
 * @param {string} value
 * @param {{ uploads: string, downloads: string, cache: string }} dirs
 * @param {(p: string) => boolean} exists
 */
function relocatedPath(value, dirs, exists = fs.existsSync) {
  if (!looksLikePath(value)) return null;
  // Séparateurs des deux systèmes : un chemin écrit sous Windows se lit aussi ici.
  const parts = value.split(/[\\/]+/);
  const name = parts[parts.length - 1];
  const folder = parts[parts.length - 2];
  if (!name || !Object.prototype.hasOwnProperty.call(dirs, folder)) return null;
  if (exists(value)) return null;
  const candidate = path.join(dirs[folder], name);
  return candidate !== value && exists(candidate) ? candidate : null;
}

/**
 * Réécrit, en place, les chemins des fichiers déplacés dans une donnée JSON.
 *
 * @param {unknown} data
 * @param {{ dirs?: object, exists?: (p: string) => boolean }} [options]
 * @returns {number} Chemins réécrits
 */
function relocateMovedFiles(data, { dirs = currentDirs(), exists = fs.existsSync } = {}) {
  let count = 0;
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (typeof value === 'string') {
        const moved = relocatedPath(value, dirs, exists);
        if (moved) {
          node[key] = moved;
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

module.exports = { relocatedPath, relocateMovedFiles };
