import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultSettings, normalize, SettingsStore } from '../src/main/settings';

describe('settings', () => {
  it('tout est activé par défaut, vérification toutes les heures', () => {
    const s = defaultSettings();
    expect(s.updates).toEqual({
      autoCheck: true,
      intervalHours: 1,
      autoDownload: true,
      installOnQuit: true,
      showNotes: true,
    });
    expect(s.closeToTray).toBe(false);
    expect(s.theme).toBe('system');
    expect(s.filesDir).toBeNull();
    expect(s.pendingFilesDir).toBeNull();
  });

  it('le dossier des fichiers et son déplacement en attente', () => {
    const s = normalize({ filesDir: 'D:\\IMP', pendingFilesDir: '   ' });
    expect(s.filesDir).toBe('D:\\IMP');
    expect(s.pendingFilesDir).toBeNull();
    expect(normalize({ filesDir: 42 }).filesDir).toBeNull();
  });

  it('ramène des valeurs invalides aux valeurs par défaut', () => {
    const s = normalize({
      botRoot: '  ',
      closeToTray: 'oui',
      updates: { intervalHours: 5, autoDownload: false },
      window: { x: 0, y: 0, width: 50, height: 900 },
    });
    expect(s.botRoot).toBeNull();
    expect(s.closeToTray).toBe(false);
    expect(s.updates.intervalHours).toBe(1);
    expect(s.updates.autoDownload).toBe(false);
    expect(s.window).toBeNull();
    expect(normalize('n’importe quoi')).toEqual(defaultSettings());
  });

  it('une installation existante garde la fermeture dans la zone de notification', () => {
    // Les versions d'avant la 0.6.0 écrivaient toujours cette valeur au lancement.
    expect(normalize({ closeToTray: true, lastVersion: '0.5.0' }).closeToTray).toBe(true);
  });

  it('le thème choisi, et rien d’autre', () => {
    expect(normalize({ theme: 'light' }).theme).toBe('light');
    expect(normalize({ theme: 'rose' }).theme).toBe('system');
  });

  it('écrit et relit, et survit à un fichier abîmé', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'imp-set-')), 'sub', 'desktop.json');
    const store = new SettingsStore(file);
    store.update((s) => {
      s.updates.intervalHours = 12;
      s.lastVersion = '0.1.0';
    });
    const again = new SettingsStore(file).get();
    expect(again.updates.intervalHours).toBe(12);
    expect(again.lastVersion).toBe('0.1.0');
    writeFileSync(file, '{ abîmé');
    expect(new SettingsStore(file).get()).toEqual(defaultSettings());
    expect(readFileSync(file, 'utf8')).toBe('{ abîmé');
  });
});
