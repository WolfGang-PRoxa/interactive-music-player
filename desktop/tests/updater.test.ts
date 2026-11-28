import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { defaultSettings, type UpdateSettings } from '../src/main/settings';
import { shortMessage, Updater, type UpdateStatus } from '../src/main/updater';

class FakeBackend extends EventEmitter {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  checks = 0;
  installed: Array<[boolean | undefined, boolean | undefined]> = [];
  next: 'none' | 'found' | 'fail' = 'none';
  async checkForUpdates(): Promise<unknown> {
    this.checks += 1;
    this.emit('checking-for-update');
    if (this.next === 'fail') throw new Error('getaddrinfo ENOTFOUND api.github.com');
    if (this.next === 'none') this.emit('update-not-available', { version: '0.1.0' });
    else {
      this.emit('update-available', { version: '0.1.1' });
      if (this.autoDownload) {
        this.emit('download-progress', { percent: 42.4 });
        this.emit('update-downloaded', { version: '0.1.1' });
      }
    }
    return null;
  }
  async downloadUpdate(): Promise<unknown> {
    this.emit('update-downloaded', { version: '0.1.1' });
    return null;
  }
  quitAndInstall(silent?: boolean, run?: boolean): void {
    this.installed.push([silent, run]);
  }
}

function setup(over: Partial<UpdateSettings> = {}, packaged = true) {
  const backend = new FakeBackend();
  const settings = { ...defaultSettings().updates, ...over };
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  const statuses: UpdateStatus[] = [];
  const downloaded: string[] = [];
  let installRequested: (() => void) | null = null;
  const updater = new Updater({
    backend,
    packaged,
    settings: () => settings,
    onStatus: (s) => statuses.push(s),
    onDownloaded: (info) => downloaded.push(info.version),
    onInstall: (install) => (installRequested = install),
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => ((t as { cleared: boolean }).cleared = true),
    now: () => new Date('2026-11-28T18:00:00Z'),
  });
  return { backend, settings, timers, statuses, downloaded, updater, install: () => installRequested };
}

describe('Updater', () => {
  it('hors application installée, ne cherche rien', async () => {
    const { backend, updater, statuses } = setup({}, false);
    updater.start();
    await updater.check();
    expect(backend.checks).toBe(0);
    expect(statuses.at(-1)?.state).toBe('unavailable');
  });

  it('vérifie au lancement puis toutes les heures, avec les réglages appliqués', async () => {
    const { backend, updater, timers, statuses } = setup();
    updater.start();
    await Promise.resolve();
    expect(backend.checks).toBe(1);
    expect(backend.autoDownload).toBe(true);
    expect(backend.autoInstallOnAppQuit).toBe(true);
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(3600_000);
    expect(statuses.at(-1)).toEqual({ state: 'up-to-date', checkedAt: '2026-11-28T18:00:00.000Z' });
    timers[0].fn();
    await Promise.resolve();
    expect(backend.checks).toBe(2);
    expect(timers).toHaveLength(2);
  });

  it('sans vérification automatique, aucun minuteur ; un changement de réglage replanifie', () => {
    const { backend, updater, timers, settings } = setup({ autoCheck: false });
    updater.start();
    expect(backend.checks).toBe(0);
    expect(timers).toHaveLength(0);
    settings.autoCheck = true;
    settings.intervalHours = 6;
    updater.settingsChanged();
    expect(timers.at(-1)?.ms).toBe(6 * 3600_000);
    expect(backend.checks).toBe(0); // pas de vérification surprise au changement
    settings.installOnQuit = false;
    updater.settingsChanged();
    expect(timers.filter((t) => !t.cleared)).toHaveLength(1);
    expect(backend.autoInstallOnAppQuit).toBe(false);
  });

  it('télécharge tout seul, puis installe après l’extinction demandée', async () => {
    const { backend, updater, statuses, downloaded, install } = setup();
    backend.next = 'found';
    await updater.check();
    expect(statuses.map((s) => s.state)).toEqual(['checking', 'available', 'downloading', 'downloaded']);
    expect(statuses.find((s) => s.state === 'downloading')?.percent).toBe(42);
    expect(downloaded).toEqual(['0.1.1']);
    // Une version attend : pas de nouvelle vérification.
    await updater.check();
    expect(backend.checks).toBe(1);

    expect(updater.install()).toBe(true);
    expect(backend.installed).toHaveLength(0); // le bot s'éteint d'abord
    install()!();
    expect(backend.installed).toEqual([[true, true]]);
  });

  it('téléchargement manuel quand le réglage est coupé', async () => {
    const { backend, updater } = setup({ autoDownload: false });
    backend.next = 'found';
    await updater.check();
    expect(updater.getStatus().state).toBe('available');
    expect(updater.install()).toBe(false);
    await updater.download();
    expect(updater.getStatus().state).toBe('downloaded');
  });

  it('une erreur réseau se dit en clair', async () => {
    const { backend, updater } = setup();
    backend.next = 'fail';
    const status = await updater.check();
    expect(status).toMatchObject({ state: 'error', message: 'connexion à GitHub impossible.' });
  });

  it('messages lisibles', () => {
    expect(shortMessage(new Error('HttpError: 404 Not Found\nmore'))).toMatch(/aucune version/);
    expect(shortMessage('a'.repeat(200))).toHaveLength(158);
  });
});
