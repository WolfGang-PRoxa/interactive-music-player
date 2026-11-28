/**
 * Pont de la fenêtre d'état : l'instantané, ses mises à jour, et les clics.
 * Rien d'autre ne passe.
 */

import { contextBridge, ipcRenderer } from 'electron';

import type { Snapshot } from '../shared/view';

contextBridge.exposeInMainWorld('imp', {
  snapshot: (): Promise<Snapshot | null> => ipcRenderer.invoke('launcher:snapshot'),
  act: (id: string, value?: string): void => ipcRenderer.send('launcher:act', id, value ?? null),
  onState: (callback: (snapshot: Snapshot) => void): void => {
    ipcRenderer.on('launcher:state', (_event, snapshot: Snapshot) => callback(snapshot));
  },
});
