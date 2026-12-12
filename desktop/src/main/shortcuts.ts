/**
 * Raccourcis vers l'application : Bureau et menu Démarrer (menu des
 * applications sous Linux), comme dans ULA et CV Studio.
 *
 * Le nom (« Interactive Music Player.lnk ») et les emplacements sont ceux de
 * l'installeur : la désinstallation retire aussi un raccourci recréé ici. Une
 * mise à jour, elle, ne recrée pas un raccourci que l'utilisateur a supprimé :
 * les réglages servent à le remettre.
 *
 * Avant chaque opération, l'emplacement est relu (shortcutRules.ts) : le
 * tableau de bord ne transmet qu'un identifiant d'emplacement, jamais un
 * chemin. Un raccourci retiré part à la corbeille.
 *
 * Seule l'application installée en a : l'installeur NSIS sous Windows,
 * l'AppImage sous Linux.
 */

import { app, shell } from 'electron';
import { access, chmod, copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import {
  classify,
  enableAction,
  isPresent,
  launchesApp,
  readDesktopEntry,
  removable,
  shortcutFile,
  writeDesktopEntry,
  type Launch,
  type ShortcutLink,
  type ShortcutStatus,
} from './shortcutRules';

export type ShortcutPlace = 'desktop' | 'menu';

export interface PlaceState {
  id: ShortcutPlace;
  status: ShortcutStatus;
  present: boolean;
}

export interface ShortcutsState {
  supported: boolean;
  platform: NodeJS.Platform;
  places: PlaceState[];
}

export type ShortcutOutcome = 'created' | 'repaired' | 'removed' | 'unchanged' | 'refused' | 'failed';

const APP_ID = 'com.wolfgangproxa.interactive-music-player';
const DESCRIPTION = 'Discord music bot and its dashboard';
const WINDOWS = process.platform === 'win32';
const FILE = shortcutFile();

function dataHome(): string {
  return process.env.XDG_DATA_HOME || join(app.getPath('home'), '.local', 'share');
}

function placeDir(id: ShortcutPlace): string {
  if (id === 'desktop') return app.getPath('desktop');
  if (WINDOWS) return join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  return join(dataHome(), 'applications');
}

/** Profondeur de recherche des autres raccourcis : le menu Démarrer range souvent les applis dans un dossier. */
function placeDepth(id: ShortcutPlace): number {
  return id === 'menu' && WINDOWS ? 1 : 0;
}

export function shortcutsSupported(): boolean {
  if (!app.isPackaged) return false;
  return WINDOWS || (process.platform === 'linux' && Boolean(process.env.APPIMAGE));
}

/** Ce que lance le raccourci : l'exécutable installé, ou l'AppImage. */
function expectedLaunch(): Launch {
  return { target: (!WINDOWS && process.env.APPIMAGE) || process.execPath, args: '' };
}

async function exists(file: string | undefined | null): Promise<boolean> {
  if (!file) return false;
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function readLink(file: string): Promise<ShortcutLink> {
  try {
    if (WINDOWS) {
      const link = shell.readShortcutLink(file);
      return { target: link.target, args: link.args };
    }
    return readDesktopEntry(await readFile(file, 'utf8'));
  } catch (error) {
    return { error: String((error as Error)?.message ?? error) };
  }
}

async function writeLink(file: string, operation: 'create' | 'replace'): Promise<boolean> {
  const { target, args } = expectedLaunch();
  if (WINDOWS) {
    return shell.writeShortcutLink(file, operation, {
      target,
      args,
      cwd: dirname(target),
      description: DESCRIPTION,
      icon: target,
      iconIndex: 0,
      appUserModelId: APP_ID,
    });
  }
  // L'icône est dans l'archive de l'application : le menu et le bureau ont
  // besoin d'un vrai fichier.
  const icon = join(dataHome(), 'icons', 'interactive-music-player.png');
  await mkdir(dirname(icon), { recursive: true });
  await copyFile(join(app.getAppPath(), 'build', 'icon.png'), icon);
  await writeFile(file, writeDesktopEntry({ target, args, icon, description: DESCRIPTION }), 'utf8');
  await chmod(file, 0o755);
  return true;
}

/** Les raccourcis de l'emplacement (et de ses sous-dossiers jusqu'à `depth`), sauf celui au nom de l'application. */
async function listLinks(dir: string, depth: number, prefix = ''): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(join(dir, prefix), { withFileTypes: true });
  } catch {
    return [];
  }
  const extension = WINDOWS ? /\.lnk$/i : /\.desktop$/i;
  const found: string[] = [];
  for (const entry of entries) {
    const rel = join(prefix, entry.name);
    if (entry.isDirectory() && depth > 0) found.push(...(await listLinks(dir, depth - 1, rel)));
    else if (entry.isFile() && extension.test(entry.name) && rel.toLowerCase() !== FILE.toLowerCase()) found.push(rel);
  }
  return found;
}

interface Inspection extends PlaceState {
  dir: string;
  /** Le raccourci trouvé : celui au nom de l'application, sinon un autre qui la lance. */
  file: string | null;
}

async function inspect(id: ShortcutPlace): Promise<Inspection> {
  const expected = expectedLaunch();
  const dir = placeDir(id);
  const main = join(dir, FILE);
  const primary = (await exists(main)) ? await readLink(main) : null;
  const others: string[] = [];
  for (const rel of await listLinks(dir, placeDepth(id))) {
    if (launchesApp(await readLink(join(dir, rel)), expected)) others.push(rel);
  }
  const status = classify({ primary, primaryTargetExists: await exists(primary?.target), others }, expected);
  const file = primary ? main : others.length ? join(dir, others[0]) : null;
  return { id, status, present: isPresent(status), dir, file };
}

export async function shortcutsState(): Promise<ShortcutsState> {
  const platform = process.platform;
  if (!shortcutsSupported()) return { supported: false, platform, places: [] };
  const places = await Promise.all((['desktop', 'menu'] as const).map(inspect));
  return { supported: true, platform, places: places.map(({ id, status, present }) => ({ id, status, present })) };
}

/**
 * Met ou retire le raccourci d'un emplacement. Mettre crée ou répare ; un
 * fichier au nom de l'application qui ouvre un autre programme n'est jamais
 * remplacé. Retirer met le raccourci de l'application à la corbeille.
 */
export async function setShortcut(id: unknown, enabled: unknown): Promise<ShortcutOutcome> {
  if (!shortcutsSupported() || (id !== 'desktop' && id !== 'menu') || typeof enabled !== 'boolean') return 'failed';
  const before = await inspect(id);
  try {
    if (!enabled) {
      if (!before.file || before.status === 'missing') return 'unchanged';
      if (!removable(before.status)) return 'refused';
      await shell.trashItem(before.file);
      return 'removed';
    }
    const action = enableAction(before.status);
    if (action === 'none') return 'unchanged';
    if (action === 'refuse') return 'refused';
    await mkdir(before.dir, { recursive: true });
    const written = await writeLink(join(before.dir, FILE), action === 'create' ? 'create' : 'replace');
    const after = await inspect(id);
    if (!written || after.status !== 'ok') return 'failed';
    return action === 'create' ? 'created' : 'repaired';
  } catch {
    return 'failed';
  }
}

/** Chemin relatif d'un raccourci, pour le journal. */
export function describePlace(id: ShortcutPlace): string {
  return relative(app.getPath('home'), join(placeDir(id), FILE));
}
