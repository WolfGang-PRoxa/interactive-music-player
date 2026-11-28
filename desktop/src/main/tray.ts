/**
 * L'icône de la zone de notification : là où vit l'application une fois ses
 * fenêtres fermées, tant que le bot tourne.
 */

import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';

import type { Phase } from './supervisor';

export interface TrayActions {
  open(): void;
  browser(): void;
  restart(): void;
  shutdown(): void;
  logs(): void;
  toggleAutostart(): void;
  checkUpdates(): void;
  installUpdate(): void;
  quit(): void;
}

export interface TrayState {
  phase: Phase;
  autostart: boolean;
  /** Une mise à jour est téléchargée et attend un redémarrage. */
  updateReady: string | null;
}

const TOOLTIPS: Record<Phase, string> = {
  running: 'Interactive Music Player — le bot tourne',
  attached: 'Interactive Music Player — le bot tourne',
  launching: 'Interactive Music Player — démarrage…',
  restarting: 'Interactive Music Player — démarrage…',
  stopping: 'Interactive Music Player — extinction…',
  setup: 'Interactive Music Player — configuration',
  idle: 'Interactive Music Player — bot arrêté',
};

export class AppTray {
  private readonly tray: Tray;
  private state: TrayState = { phase: 'idle', autostart: false, updateReady: null };

  constructor(
    iconPath: string,
    private readonly actions: TrayActions,
  ) {
    const image = nativeImage.createFromPath(iconPath);
    this.tray = new Tray(image.isEmpty() ? image : image.resize({ width: 16, height: 16 }));
    this.tray.on('click', () => this.actions.open());
    this.render();
  }

  update(partial: Partial<TrayState>): void {
    this.state = { ...this.state, ...partial };
    this.render();
  }

  destroy(): void {
    this.tray.destroy();
  }

  private render(): void {
    const { phase, autostart, updateReady } = this.state;
    const alive = phase === 'running' || phase === 'attached';
    const owned = phase === 'running' || phase === 'restarting' || phase === 'launching';
    const items: MenuItemConstructorOptions[] = [
      { label: 'Ouvrir Interactive Music Player', click: () => this.actions.open() },
      { label: 'Ouvrir dans le navigateur', enabled: alive, click: () => this.actions.browser() },
      { type: 'separator' },
      { label: 'Redémarrer le bot', enabled: alive, click: () => this.actions.restart() },
      { label: 'Éteindre le bot', enabled: alive, click: () => this.actions.shutdown() },
      { type: 'separator' },
      updateReady
        ? { label: `Redémarrer pour installer la ${updateReady}`, click: () => this.actions.installUpdate() }
        : { label: 'Rechercher les mises à jour', click: () => this.actions.checkUpdates() },
      {
        label: 'Lancer avec la session',
        type: 'checkbox',
        checked: autostart,
        click: () => this.actions.toggleAutostart(),
      },
      { label: 'Ouvrir les journaux', click: () => this.actions.logs() },
      { type: 'separator' },
      { label: owned ? 'Éteindre le bot et quitter' : 'Quitter', click: () => this.actions.quit() },
    ];
    this.tray.setContextMenu(Menu.buildFromTemplate(items));
    this.tray.setToolTip(TOOLTIPS[phase]);
  }
}
