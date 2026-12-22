/**
 * Pont de la fenêtre principale.
 *
 * La même fenêtre montre la page d'attente embarquée, puis le tableau de bord
 * servi par le bot :
 *
 *  - `impStarting` : l'étape en cours, pour la page d'attente ;
 *  - `impDesktop` : ce que le tableau de bord règle de l'application — mises
 *    à jour, fermeture dans la zone de notification, ancienne copie de la
 *    0.0.7, raccourcis, journal, dossiers des données et des fichiers. Le processus principal n'y répond que pour le tableau de bord
 *    chargé dans cette fenêtre : une autre page n'obtient rien.
 *
 * Depuis un navigateur ou un téléphone, `impDesktop` n'existe pas : le
 * tableau de bord n'y montre que la version.
 */

import { contextBridge, ipcRenderer } from 'electron';

export interface StartingState {
  caption?: string;
  progress?: number | null;
}

contextBridge.exposeInMainWorld('impStarting', {
  onState: (callback: (state: StartingState) => void): void => {
    ipcRenderer.on('starting:state', (_event, state: StartingState) => callback(state));
  },
});

/** La page d'attente est un fichier embarqué : le pont des réglages ne sert qu'au tableau de bord. */
if (location.protocol === 'http:' || location.protocol === 'https:') {
  contextBridge.exposeInMainWorld('impDesktop', {
    getState: (): Promise<unknown> => ipcRenderer.invoke('desktop:state'),
    setUpdates: (partial: Record<string, unknown>): Promise<unknown> =>
      ipcRenderer.invoke('desktop:set-updates', partial),
    setCloseToTray: (value: boolean): Promise<unknown> => ipcRenderer.invoke('desktop:set-close-to-tray', value),
    /** Thème choisi : `system`, `light` ou `dark`. */
    setTheme: (value: string): Promise<unknown> => ipcRenderer.invoke('desktop:set-theme', value),
    /** Raccourcis du Bureau et du menu Démarrer : état, puis mettre ou retirer. */
    getShortcuts: (): Promise<unknown> => ipcRenderer.invoke('desktop:shortcuts'),
    setShortcut: (place: 'desktop' | 'menu', enabled: boolean): Promise<unknown> =>
      ipcRenderer.invoke('desktop:set-shortcut', place, enabled),
    checkNow: (): Promise<unknown> => ipcRenderer.invoke('desktop:check'),
    download: (): Promise<unknown> => ipcRenderer.invoke('desktop:download'),
    install: (): Promise<boolean> => ipcRenderer.invoke('desktop:install'),
    removeLegacyCopy: (): Promise<unknown> => ipcRenderer.invoke('desktop:remove-legacy'),
    openLog: (): Promise<unknown> => ipcRenderer.invoke('desktop:open-log'),
    openFolder: (which: 'data' | 'files'): Promise<unknown> => ipcRenderer.invoke('desktop:open-folder', which),
    /** Choisit le nouveau dossier des fichiers ; le déplacement se fait au prochain démarrage du bot. */
    chooseFilesFolder: (): Promise<unknown> => ipcRenderer.invoke('desktop:files-choose'),
    defaultFilesFolder: (): Promise<unknown> => ipcRenderer.invoke('desktop:files-default'),
    cancelFilesMove: (): Promise<unknown> => ipcRenderer.invoke('desktop:files-cancel'),
    restartBot: (): Promise<unknown> => ipcRenderer.invoke('desktop:restart-bot'),
    /** Version dont les nouveautés restent à montrer ; ne la rend qu'une fois. */
    takePendingNotes: (): Promise<string | null> => ipcRenderer.invoke('desktop:take-notes'),
    onUpdateStatus: (callback: (status: unknown) => void): void => {
      ipcRenderer.on('desktop:update-status', (_event, status: unknown) => callback(status));
    },
  });
}
