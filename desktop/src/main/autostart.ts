/**
 * Démarrage avec la session : le bot démarre en arrière-plan, sans fenêtre
 * (`--background`).
 *
 * Windows passe par Electron (clé Run de l'utilisateur). Linux par un fichier
 * `.desktop` dans `~/.config/autostart`, qu'Electron ne sait pas écrire.
 */

import { app } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const BACKGROUND_FLAG = '--background';

function linuxEntry(): string {
  const config = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(config, 'autostart', 'interactive-music-player.desktop');
}

/** L'exécutable à relancer : l'AppImage lui-même, pas son point de montage temporaire. */
function linuxExecutable(): string {
  return process.env.APPIMAGE || process.execPath;
}

export function isAutostartEnabled(): boolean {
  if (process.platform === 'linux') return existsSync(linuxEntry());
  return app.getLoginItemSettings({ args: [BACKGROUND_FLAG] }).openAtLogin;
}

export function setAutostart(enabled: boolean): void {
  if (process.platform === 'linux') {
    const file = linuxEntry();
    if (!enabled) {
      rmSync(file, { force: true });
      return;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      [
        '[Desktop Entry]',
        'Type=Application',
        'Name=Interactive Music Player',
        `Exec="${linuxExecutable()}" ${BACKGROUND_FLAG}`,
        'X-GNOME-Autostart-enabled=true',
        '',
      ].join('\n'),
    );
    return;
  }
  app.setLoginItemSettings({ openAtLogin: enabled, args: [BACKGROUND_FLAG] });
}
