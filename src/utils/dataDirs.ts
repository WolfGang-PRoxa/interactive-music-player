/**
 * dataDirs — Où le bot range ses données.
 *
 * Tout part de la racine partagée, `process.cwd()` : `.env` et `data/` y
 * vivent (réglages, playlists, sessions, journaux). C'est le cas lancé depuis
 * un clone du dépôt, et rien n'y change.
 *
 * L'application de bureau suit en plus le standard des apps de Romain :
 * données légères dans `%APPDATA%`, données lourdes dans `%LOCALAPPDATA%`.
 * Elle lance le bot avec `%APPDATA%\Interactive Music Player` comme répertoire
 * de travail, et désigne par `IMP_HEAVY_DIR` le dossier des données lourdes :
 * le cache de préchargement, les fichiers envoyés et les téléchargements.
 * Sans cette variable, ces dossiers restent sous `data/`.
 */

import path from 'path';

/** Données légères : `data/` sous la racine partagée. */
const DATA_DIR = path.join(process.cwd(), 'data');

/**
 * Dossier des données lourdes.
 *
 * Lu à l'appel, et non au chargement du module, pour qu'une valeur posée par
 * `.env` soit vue même si ce module est chargé avant dotenv.
 */
function heavyDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = String(env.IMP_HEAVY_DIR || '').trim();
  return configured ? path.resolve(process.cwd(), configured) : DATA_DIR;
}

/** Fichiers envoyés depuis le tableau de bord. */
function uploadsDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(heavyDir(env), 'uploads');
}

/** Cache de préchargement des pistes. */
function cacheDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(heavyDir(env), 'cache');
}

/** Destination par défaut des téléchargements. */
function downloadsDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(heavyDir(env), 'downloads');
}

export { DATA_DIR, heavyDir, uploadsDir, cacheDir, downloadsDir };
