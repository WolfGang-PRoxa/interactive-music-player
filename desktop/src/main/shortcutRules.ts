/**
 * Règles des raccourcis vers l'application (reprises d'ULA et de CV Studio),
 * sans Electron, pour être testées seules.
 *
 * Un emplacement (Bureau, menu Démarrer) est dans l'un de ces états :
 *   missing     aucun raccourci vers l'application ;
 *   ok          le raccourci au nom de l'application ouvre cette installation ;
 *   other-name  pas de raccourci à ce nom, mais un autre ouvre l'application ;
 *   outdated    il ouvre une autre copie de l'application (ancien emplacement) ;
 *   broken      il ouvre un fichier qui n'existe plus ;
 *   foreign     il ouvre un autre programme, ou n'est pas un raccourci lisible.
 *
 * Sous Windows, les chemins se comparent sans tenir compte de la casse ; sous
 * Linux, à l'identique.
 */

import { posix, win32 } from 'node:path';

/** Le nom de l'installeur (`shortcutName` d'electron-builder.yml) : la désinstallation retire le raccourci. */
export const SHORTCUT_NAME = 'Interactive Music Player';

export type ShortcutStatus = 'missing' | 'ok' | 'other-name' | 'outdated' | 'broken' | 'foreign';

export interface ShortcutLink {
  target?: string;
  args?: string;
  error?: string;
}

export interface Launch {
  target: string;
  args?: string;
}

export function shortcutFile(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? `${SHORTCUT_NAME}.lnk` : 'interactive-music-player.desktop';
}

/** Chemin comparable : séparateurs unifiés, sans guillemets (et sans casse sous Windows). */
export function normalizePath(value: string | undefined, platform: NodeJS.Platform = process.platform): string {
  const text = String(value ?? '')
    .trim()
    .replace(/^"(.*)"$/, '$1');
  if (!text) return '';
  if (platform === 'win32')
    return win32
      .normalize(text)
      .replace(/[\\]+$/, '')
      .toLowerCase();
  return posix.normalize(text).replace(/\/+$/, '');
}

/** Arguments comparables : guillemets et espaces superflus retirés, chemins normalisés. */
export function normalizeArgs(value: string | undefined, platform: NodeJS.Platform = process.platform): string {
  return String(value ?? '')
    .trim()
    .split(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .filter(Boolean)
    .map((a) => normalizePath(a, platform))
    .join(' ');
}

/** Le raccourci lance-t-il exactement cette installation (même exécutable, mêmes arguments) ? */
export function launchesApp(
  link: ShortcutLink | null,
  expected: Launch,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (!link?.target || normalizePath(link.target, platform) !== normalizePath(expected.target, platform)) return false;
  return normalizeArgs(link.args, platform) === normalizeArgs(expected.args, platform);
}

/** Le raccourci vise-t-il une copie de l'application (même nom d'exécutable) ailleurs ? */
export function looksLikeApp(
  link: ShortcutLink | null,
  expected: Launch,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (!link?.target) return false;
  const p = platform === 'win32' ? win32 : posix;
  const name = (c: string): string =>
    p.basename(normalizePath(c, platform)).replace(/-\d+(\.\d+)*(-[\w.]+)?(?=\.appimage$)/i, '');
  return name(link.target) === name(expected.target);
}

export interface Found {
  /** Le raccourci au nom de l'application, null s'il n'existe pas. */
  primary: ShortcutLink | null;
  /** Sa cible existe-t-elle ? */
  primaryTargetExists?: boolean;
  /** Les autres raccourcis de l'emplacement qui lancent l'application. */
  others?: string[];
}

export function classify(found: Found, expected: Launch, platform: NodeJS.Platform = process.platform): ShortcutStatus {
  const { primary, primaryTargetExists = true, others = [] } = found;
  if (!primary) return others.length ? 'other-name' : 'missing';
  if (primary.error || !primary.target) return 'foreign';
  if (launchesApp(primary, expected, platform)) return 'ok';
  if (!primaryTargetExists) return 'broken';
  if (looksLikeApp(primary, expected, platform)) return 'outdated';
  return 'foreign';
}

/** L'application a-t-elle un raccourci qui marche à cet emplacement ? */
export function isPresent(status: ShortcutStatus): boolean {
  return status === 'ok' || status === 'other-name';
}

/**
 * Ce que fait « activer » : créer, réparer un raccourci périmé, ou rien. Un
 * fichier au nom de l'application qui ouvre un autre programme n'est jamais
 * écrasé (`refuse`).
 */
export function enableAction(status: ShortcutStatus): 'create' | 'repair' | 'refuse' | 'none' {
  switch (status) {
    case 'missing':
      return 'create';
    case 'outdated':
    case 'broken':
      return 'repair';
    case 'foreign':
      return 'refuse';
    default:
      return 'none';
  }
}

/** Le raccourci trouvé peut-il être mis à la corbeille par l'application ? */
export function removable(status: ShortcutStatus): boolean {
  return status === 'ok' || status === 'other-name' || status === 'outdated' || status === 'broken';
}

/* -- Fichiers .desktop (Linux) -------------------------------------------- */

/** Découpe la ligne Exec d'un .desktop. */
export function readDesktopEntry(text: string): ShortcutLink {
  const entry = /^\[Desktop Entry\]/m.test(text);
  const exec = /^Exec=(.*)$/m.exec(text)?.[1];
  if (!entry || !exec) return { error: 'not a readable .desktop entry' };
  const parts = exec.trim().match(/"(?:[^"\\]|\\.)*"|\S+/g) ?? [];
  const target = (parts.shift() ?? '').replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1');
  const args = parts.filter((m) => !/^%[fFuUick]$/.test(m)).join(' ');
  return { target, args };
}

function quote(value: string): string {
  return /[\s"\\$`]/.test(value) ? `"${value.replace(/(["\\$`])/g, '\\$1')}"` : value;
}

export function writeDesktopEntry(options: {
  target: string;
  args?: string;
  icon: string;
  description: string;
}): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${SHORTCUT_NAME}`,
    `Comment=${options.description}`,
    `Exec=${[quote(options.target), options.args].filter(Boolean).join(' ')}`,
    `Icon=${options.icon}`,
    'Terminal=false',
    'Categories=AudioVideo;Audio;',
    `StartupWMClass=${SHORTCUT_NAME}`,
    '',
  ].join('\n');
}
