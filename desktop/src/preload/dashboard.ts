/**
 * Pont de la fenêtre principale.
 *
 * La même fenêtre montre la page d'attente embarquée, puis le tableau de bord
 * servi par le bot. La page d'attente reçoit l'étape en cours.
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
