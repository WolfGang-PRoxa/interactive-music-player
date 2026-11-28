/**
 * Où l'application range ce qu'elle écrit, selon le standard des applications
 * de bureau de l'auteur : jamais dans Documents ni dans le dossier du
 * programme.
 *
 *  - données légères (`.env`, réglages, playlists, sessions, journaux) :
 *    `%APPDATA%\Interactive Music Player` ;
 *  - données lourdes (imports, cache, téléchargements, cache de Chromium) :
 *    `%LOCALAPPDATA%\Interactive Music Player`.
 *
 * Sous Linux, les dossiers XDG équivalents. `legacy` est le dossier de la 0.0.7
 * (application Tauri), dont les données sont reprises au premier lancement.
 */

import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

export const PRODUCT_NAME = 'Interactive Music Player';
export const LEGACY_IDENTIFIER = 'com.wolfgangproxa.interactive-music-player';

export interface Folders {
  /** Données légères : répertoire de travail du bot. */
  light: string;
  /** Données lourdes. */
  heavy: string;
  /** Dossier de l'application Tauri (0.0.7 et avant). */
  legacy: string;
}

export function folders(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): Folders {
  // Les chemins suivent le système visé, pas celui qui exécute : les tests
  // vérifient ainsi les chemins Windows depuis Linux.
  const join = platform === 'win32' ? win32.join : posix.join;
  if (platform === 'win32') {
    const roaming = env.APPDATA || join(home, 'AppData', 'Roaming');
    const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    return {
      light: join(roaming, PRODUCT_NAME),
      heavy: join(local, PRODUCT_NAME),
      legacy: join(local, LEGACY_IDENTIFIER),
    };
  }
  if (platform === 'darwin') {
    const support = join(home, 'Library', 'Application Support');
    return {
      light: join(support, PRODUCT_NAME),
      heavy: join(home, 'Library', 'Caches', PRODUCT_NAME),
      legacy: join(support, LEGACY_IDENTIFIER),
    };
  }
  const config = env.XDG_CONFIG_HOME || join(home, '.config');
  const data = env.XDG_DATA_HOME || join(home, '.local', 'share');
  return {
    light: join(config, PRODUCT_NAME),
    heavy: join(data, PRODUCT_NAME),
    legacy: join(data, LEGACY_IDENTIFIER),
  };
}
