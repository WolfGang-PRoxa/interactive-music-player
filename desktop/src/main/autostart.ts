/**
 * Démarrage avec la session : le bot démarre en arrière-plan, sans fenêtre
 * (`--background`).
 *
 * Windows passe par Electron (clé Run de l'utilisateur). Linux par un fichier
 * `.desktop` dans `~/.config/autostart`, qu'Electron ne sait pas écrire.
 *
 * La 0.0.7 (Tauri) écrivait la même valeur Run, sous le nom du produit, et un
 * fichier `Interactive Music Player.desktop` sous Linux : `adoptLegacyAutostart`
 * reprend l'option et pointe l'entrée vers la nouvelle application.
 */

import { app } from 'electron';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const BACKGROUND_FLAG = '--background';

/**
 * Nom de la valeur Run : celui qu'employait la 0.0.7. L'activer écrase donc
 * directement l'ancienne entrée, qui visait un programme supprimé.
 */
export const RUN_VALUE_NAME = 'Interactive Music Player';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';

/** La commande d'une valeur Run, lue dans la sortie de `reg query`. */
export function runValueCommand(output: string, name = RUN_VALUE_NAME): string | null {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(.+?)\s{4}REG_(?:EXPAND_)?SZ\s{4}(.*)$/.exec(line);
    if (match && match[1] === name) return match[2].trim();
  }
  return null;
}

/** Cette commande lance-t-elle un autre programme que celui-ci ? */
export function pointsElsewhere(command: string, execPath: string): boolean {
  return !command.toLowerCase().includes(execPath.toLowerCase());
}

function legacyLinuxEntry(): string {
  const config = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(config, 'autostart', 'Interactive Music Player.desktop');
}

/**
 * Reprend le démarrage avec la session de la 0.0.7. Rend `true` s'il y en
 * avait un ; ne fait rien sinon.
 */
export function adoptLegacyAutostart(): boolean {
  if (process.platform === 'linux') {
    const old = legacyLinuxEntry();
    if (!existsSync(old)) return false;
    setAutostart(true);
    rmSync(old, { force: true });
    return true;
  }
  if (process.platform !== 'win32') return false;
  const query = spawnSync('reg', ['query', RUN_KEY, '/v', RUN_VALUE_NAME], { encoding: 'utf8', windowsHide: true });
  if (query.status !== 0) return false;
  const command = runValueCommand(query.stdout);
  if (!command || !pointsElsewhere(command, process.execPath)) return false;
  setAutostart(true);
  return true;
}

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
  app.setLoginItemSettings({ openAtLogin: enabled, args: [BACKGROUND_FLAG], name: RUN_VALUE_NAME });
}
