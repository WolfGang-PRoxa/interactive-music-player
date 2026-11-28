/**
 * Interactive Music Player, en application de bureau.
 *
 * Une coquille autour du bot : elle le lance avec le Node d'Electron, le
 * surveille, et montre son tableau de bord dans une fenêtre. Le bot reste un
 * serveur Node : le tableau de bord s'ouvre toujours dans n'importe quel
 * navigateur, sur cette machine comme ailleurs.
 */

import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, screen, shell, type WebContents } from 'electron';
import { autoUpdater } from 'electron-updater';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { adoptLegacyAutostart, isAutostartEnabled, setAutostart, BACKGROUND_FLAG } from './autostart';
import { findInPath, isBotRoot, resolveLayout } from './botLayout';
import { isExternalLink } from './links';
import { hasLegacyCopy, legacyBotRoot, MARKER, migrate, needsMigration, removeLegacyCopy } from './migration';
import { folders } from './paths';
import { INTERVAL_CHOICES, SettingsStore, type UpdateSettings } from './settings';
import { Supervisor, type Host, type Phase } from './supervisor';
import { AppTray } from './tray';
import { Updater, type UpdateStatus } from './updater';
import type { Snapshot } from '../shared/view';

const dirs = folders();

// Ce que Chromium écrit (cache, verrous, rapports de plantage) est une donnée
// lourde : il va avec les autres, hors du profil itinérant, et laisse le
// dossier léger au bot et à desktop.json. À poser avant que l'application ne
// soit prête.
app.setPath('userData', join(dirs.heavy, 'Chromium'));
app.setPath('sessionData', join(dirs.heavy, 'Chromium'));

const background = process.argv.includes(BACKGROUND_FLAG);
const settings = new SettingsStore(join(dirs.light, 'desktop.json'));
const version = app.getVersion();
const previousVersion = settings.get().lastVersion;

let launcher: BrowserWindow | null = null;
let dashboard: BrowserWindow | null = null;
/** La fenêtre principale montre-t-elle encore la page d'attente ? */
let waiting = false;
/** Origine du tableau de bord chargé : la seule où la fenêtre principale navigue. */
let dashboardOrigin: string | null = null;
let lastSnapshot: Snapshot | null = null;
let tray: AppTray | null = null;
let exiting = false;

const iconPath = (): string => join(app.getAppPath(), 'build', 'icon.png');

function pageUrl(page: string): { url?: string; file?: string } {
  const devServer = process.env.ELECTRON_RENDERER_URL;
  return devServer ? { url: `${devServer}/${page}` } : { file: join(__dirname, '../renderer', page) };
}

function loadPage(window: BrowserWindow, page: string): void {
  const target = pageUrl(page);
  if (target.url) void window.loadURL(target.url);
  else void window.loadFile(target.file!);
}

/** Les liens qui visent un onglet partent dans le navigateur de l'utilisateur. */
function guardLinks(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (isExternalLink(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    let origin: string | null = null;
    try {
      origin = new URL(url).origin;
    } catch {
      // adresse illisible : refusée plus bas
    }
    const internal = url.startsWith('file:') || (origin !== null && origin === dashboardOrigin);
    const devPage = process.env.ELECTRON_RENDERER_URL && url.startsWith(process.env.ELECTRON_RENDERER_URL);
    if (internal || devPage) return;
    event.preventDefault();
    if (isExternalLink(url)) void shell.openExternal(url);
  });
}

/** Raccourcis communs aux applications de bureau : Ctrl+W ferme, Ctrl+= / Ctrl+- / Ctrl+0 zooment. */
function bindShortcuts(window: BrowserWindow): void {
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
    const contents = window.webContents;
    const key = input.key.toLowerCase();
    if (key === 'w') window.close();
    else if (key === '=' || key === '+') contents.setZoomLevel(Math.min(contents.getZoomLevel() + 0.5, 4));
    else if (key === '-') contents.setZoomLevel(Math.max(contents.getZoomLevel() - 0.5, -3));
    else if (key === '0') contents.setZoomLevel(0);
    else return;
    event.preventDefault();
  });
}

function createLauncher(): BrowserWindow {
  const window = new BrowserWindow({
    title: 'Interactive Music Player',
    width: 520,
    height: 640,
    minWidth: 460,
    minHeight: 520,
    show: false,
    center: true,
    backgroundColor: '#121019',
    icon: iconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/launcher.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  window.setMenu(null);
  guardLinks(window.webContents);
  bindShortcuts(window);
  window.on('close', (event) => {
    if (exiting) return;
    event.preventDefault();
    if (supervisor.launcherClosing() === 'hide') window.hide();
    else supervisor.quit();
  });
  window.on('closed', () => {
    launcher = null;
  });
  loadPage(window, 'index.html');
  return window;
}

/** Position mémorisée, si elle tient encore sur un écran branché. */
function savedBounds(): Electron.Rectangle | null {
  const saved = settings.get().window;
  if (!saved) return null;
  const visible = screen.getAllDisplays().some((display) => {
    const area = display.workArea;
    return saved.x < area.x + area.width && saved.x + saved.width > area.x && saved.y < area.y + area.height;
  });
  return visible ? saved : null;
}

function rememberBounds(window: BrowserWindow): void {
  const bounds = window.getNormalBounds();
  settings.update((s) => (s.window = { ...bounds, maximized: window.isMaximized() }));
}

function createDashboard(): BrowserWindow {
  const saved = savedBounds();
  const window = new BrowserWindow({
    title: 'Interactive Music Player',
    width: saved?.width ?? 1360,
    height: saved?.height ?? 860,
    x: saved?.x,
    y: saved?.y,
    minWidth: 420,
    minHeight: 560,
    show: false,
    backgroundColor: '#121019',
    icon: iconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/dashboard.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  window.setMenu(null);
  if (settings.get().window?.maximized) window.maximize();
  guardLinks(window.webContents);
  bindShortcuts(window);
  window.webContents.on('did-finish-load', () => {
    if (waiting && lastSnapshot) sendStarting(lastSnapshot);
  });
  window.on('close', (event) => {
    rememberBounds(window);
    if (exiting) return;
    // Fermer la fenêtre ne coupe rien : le bot continue, l'icône permet de
    // la rouvrir. Réglable : sans la zone de notification, fermer quitte.
    event.preventDefault();
    if (settings.get().closeToTray) window.hide();
    else supervisor.quit();
  });
  window.on('closed', () => {
    dashboard = null;
    waiting = false;
    dashboardOrigin = null;
  });
  waiting = true;
  loadPage(window, 'starting.html');
  return window;
}

/** Recopie l'étape en cours sur la page d'attente. */
function sendStarting(snapshot: Snapshot): void {
  if (!dashboard || !waiting) return;
  const running = snapshot.steps.find((step) => step.state === 'running');
  dashboard.webContents.send('starting:state', {
    caption: running?.caption ?? snapshot.headline,
    progress: snapshot.progress,
  });
}

function reveal(window: BrowserWindow): void {
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

const host: Host = {
  publish(snapshot: Snapshot, phase: Phase) {
    lastSnapshot = snapshot;
    launcher?.webContents.send('launcher:state', snapshot);
    sendStarting(snapshot);
    tray?.update({ phase });
  },
  showLauncher() {
    launcher ??= createLauncher();
    reveal(launcher);
  },
  hideLauncher() {
    launcher?.hide();
  },
  launcherVisible() {
    return launcher?.isVisible() ?? false;
  },
  showDashboard(url: string | null) {
    dashboard ??= createDashboard();
    if (url && waiting) {
      waiting = false;
      dashboardOrigin = new URL(url).origin;
      void dashboard.loadURL(url);
    }
    reveal(dashboard);
  },
  dashboardWaiting() {
    return dashboard !== null && waiting;
  },
  dashboardOpen() {
    return dashboard !== null;
  },
  closeDashboard() {
    if (!dashboard) return;
    rememberBounds(dashboard);
    dashboard.destroy();
  },
  openExternal(url: string) {
    if (isExternalLink(url)) void shell.openExternal(url);
  },
  openPath(path: string) {
    void shell.openPath(path);
  },
  async pickFolder(title: string) {
    const options: Electron.OpenDialogOptions = { title, properties: ['openDirectory'] };
    const result = launcher ? await dialog.showOpenDialog(launcher, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  },
  exit() {
    exiting = true;
    app.quit();
  },
};

/*
 * Passage depuis la 0.0.7 (Tauri), seulement pour l'application installée :
 * en développement, le dossier de la 0.0.7 de la machine ne regarde pas le
 * dépôt. Le dossier choisi et le démarrage avec la session sont repris tout
 * de suite, avant de savoir quel bot lancer ; les données, pendant la
 * séquence de lancement, où la fenêtre d'état montre leur progression.
 */
const migrationFolders = { legacy: dirs.legacy, light: dirs.light, heavy: dirs.heavy };
const fromLegacy = app.isPackaged && existsSync(dirs.legacy) && !existsSync(join(dirs.light, MARKER));
if (fromLegacy) {
  const root = legacyBotRoot(dirs.legacy);
  if (root && !settings.get().botRoot && isBotRoot(root)) settings.update((s) => (s.botRoot = root));
  try {
    adoptLegacyAutostart();
  } catch {
    // option perdue, rien de plus : elle se réactive depuis l'icône
  }
}

const supervisor = new Supervisor({
  host,
  background,
  // Une nouvelle version peut avoir changé les commandes slash : elles sont
  // réenregistrées au premier lancement qui suit une mise à jour.
  deployPending: previousVersion !== version,
  resolveLayout: () =>
    resolveLayout({
      forcedRoot: process.env.IMP_BOT_ROOT?.trim() || null,
      chosenRoot: settings.get().botRoot,
      packaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      repoRoot: resolve(app.getAppPath(), '..'),
      execPath: process.execPath,
      light: dirs.light,
      heavy: dirs.heavy,
      systemNode: findInPath('node'),
    }),
  saveChosenRoot: (root) => settings.update((s) => (s.botRoot = root)),
  beforeLaunch:
    fromLegacy && needsMigration(migrationFolders)
      ? async (_layout, progress) => {
          migrate(migrationFolders, progress);
        }
      : undefined,
});

// ------------------------------------------------------------------
//  Mises à jour
// ------------------------------------------------------------------

const updater = new Updater({
  backend: autoUpdater,
  packaged: app.isPackaged,
  settings: () => settings.get().updates,
  onStatus(status: UpdateStatus) {
    tray?.update({ updateReady: status.state === 'downloaded' ? (status.version ?? '') : null });
    if (dashboard && !waiting) dashboard.webContents.send('desktop:update-status', status);
  },
  onDownloaded(info) {
    if (!Notification.isSupported()) return;
    const notice = new Notification({
      title: `Interactive Music Player ${info.version} est prêt`,
      body: settings.get().updates.installOnQuit
        ? "Il s'installera à la fermeture. Cliquez pour redémarrer et l'installer maintenant."
        : 'Cliquez pour redémarrer et l’installer.',
      icon: iconPath(),
    });
    notice.on('click', () => updater.install());
    notice.show();
  },
  onInstall(install) {
    // Le bot s'éteint d'abord en douceur (fondu, sauvegarde de la lecture) ;
    // l'installeur relance ensuite l'application, qui le relance.
    supervisor.quit(() => {
      exiting = true;
      install();
    });
  },
});

function notify(title: string, body: string): void {
  if (Notification.isSupported()) new Notification({ title, body, icon: iconPath() }).show();
}

/** Depuis l'icône, la vérification répond toujours : rien de nouveau se dit aussi. */
async function checkFromTray(): Promise<void> {
  const status = await updater.check();
  if (status.state === 'up-to-date') notify('Interactive Music Player est à jour', `Version ${version}.`);
  else if (status.state === 'unavailable') notify('Mises à jour', status.message ?? '');
  else if (status.state === 'error') notify('Vérification impossible', status.message ?? '');
}

// Après une mise à jour, les nouveautés s'ouvrent une fois dans le tableau de
// bord (son journal des modifications), s'il le faut.
if (previousVersion !== null && previousVersion !== version && settings.get().updates.showNotes) {
  settings.update((s) => (s.notesPending = version));
}

// ------------------------------------------------------------------
//  Pont du tableau de bord (preload/dashboard.ts)
// ------------------------------------------------------------------

/** Seul le tableau de bord chargé dans la fenêtre principale règle l'application. */
function fromDashboard(sender: WebContents): boolean {
  if (!dashboard || waiting || sender.id !== dashboard.webContents.id || !dashboardOrigin) return false;
  try {
    return new URL(sender.getURL()).origin === dashboardOrigin;
  } catch {
    return false;
  }
}

function desktopState(): unknown {
  const current = settings.get();
  return {
    version,
    packaged: app.isPackaged,
    updates: current.updates,
    intervals: INTERVAL_CHOICES,
    closeToTray: current.closeToTray,
    status: updater.getStatus(),
    legacyCopy: app.isPackaged && hasLegacyCopy(migrationFolders),
  };
}

function handleDashboard(channel: string, handler: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => (fromDashboard(event.sender) ? handler(...args) : null));
}

handleDashboard('desktop:state', () => desktopState());
handleDashboard('desktop:set-updates', (partial) => {
  if (!partial || typeof partial !== 'object') return desktopState();
  const p = partial as Partial<Record<keyof UpdateSettings, unknown>>;
  settings.update((s) => {
    for (const key of ['autoCheck', 'autoDownload', 'installOnQuit', 'showNotes'] as const) {
      if (typeof p[key] === 'boolean') s.updates[key] = p[key];
    }
    if (typeof p.intervalHours === 'number') s.updates.intervalHours = p.intervalHours;
  });
  updater.settingsChanged();
  return desktopState();
});
handleDashboard('desktop:set-close-to-tray', (value) => {
  if (typeof value === 'boolean') settings.update((s) => (s.closeToTray = value));
  return desktopState();
});
handleDashboard('desktop:check', () => updater.check());
handleDashboard('desktop:download', () => updater.download());
handleDashboard('desktop:install', () => updater.install());
handleDashboard('desktop:remove-legacy', () => {
  removeLegacyCopy(migrationFolders);
  return desktopState();
});
handleDashboard('desktop:take-notes', () => {
  const pending = settings.get().notesPending;
  if (pending) settings.update((s) => (s.notesPending = null));
  return pending;
});

/** Les boutons de la fenêtre d'état, par identifiant. */
const ACTIONS: Record<string, (value: string | null) => unknown> = {
  start: () => supervisor.start(),
  quit: () => supervisor.quit(),
  'open-logs': () => supervisor.openLogs(),
  'open-dashboard': () => supervisor.openDashboard(),
  'open-browser': () => supervisor.openInBrowser(),
  restart: () => supervisor.restart(),
  shutdown: () => supervisor.confirmShutdown(),
  'confirm-shutdown': () => supervisor.shutdown(),
  cancel: () => supervisor.cancel(),
  reconfigure: () => supervisor.reconfigure(),
  'open-portal': () => supervisor.openPortal(),
  'submit-token': (value) => supervisor.submitToken(value ?? ''),
  invite: () => supervisor.inviteAndStart(),
  later: () => supervisor.finishSetup(),
  'choose-folder': () => supervisor.chooseFolder(),
  'default-folder': () => supervisor.useDefaultFolder(),
};

function fromLauncher(sender: WebContents): boolean {
  return launcher !== null && sender.id === launcher.webContents.id;
}

ipcMain.handle('launcher:snapshot', (event) => (fromLauncher(event.sender) ? supervisor.getSnapshot() : null));
ipcMain.on('launcher:act', (event, id: unknown, value: unknown) => {
  if (!fromLauncher(event.sender) || typeof id !== 'string') return;
  const action = ACTIONS[id];
  if (action) void action(typeof value === 'string' ? value : null);
});

if (!app.requestSingleInstanceLock()) {
  // Une seconde ouverture ne lance rien : la première se montre.
  app.exit(0);
} else {
  app.on('second-instance', () => supervisor.showMain());

  // Les fenêtres se cachent au lieu de se fermer ; l'application vit dans la
  // zone de notification.
  app.on('window-all-closed', () => {});

  // Quitter par le système (fin de session, Alt+F4 sur la dernière fenêtre) :
  // le bot s'éteint d'abord en douceur.
  app.on('before-quit', (event) => {
    if (exiting) return;
    event.preventDefault();
    supervisor.quit();
  });
  app.on('will-quit', () => supervisor.killNow());

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    settings.update((s) => (s.lastVersion = version));
    tray = new AppTray(iconPath(), {
      open: () => supervisor.showMain(),
      browser: () => void supervisor.openInBrowser(),
      restart: () => void supervisor.restart(),
      shutdown: () => supervisor.confirmShutdown(),
      logs: () => supervisor.openLogs(),
      toggleAutostart: () => {
        setAutostart(!isAutostartEnabled());
        tray?.update({ autostart: isAutostartEnabled() });
      },
      checkUpdates: () => void checkFromTray(),
      installUpdate: () => updater.install(),
      quit: () => supervisor.quit(),
    });
    tray.update({ autostart: isAutostartEnabled() });
    supervisor.start();
    updater.start();
  });
}
