import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Layout } from '../src/main/botLayout';
import { type Host, type Phase, Supervisor } from '../src/main/supervisor';

/** Un faux bot : il ouvre son port, note son environnement, et sort en 75 une fois si on le lui demande. */
const FAKE_BOT = `
const fs = require('fs');
const http = require('http');
const port = Number(/PORT=(\\d+)/.exec(fs.readFileSync('.env', 'utf8'))[1]);
fs.appendFileSync('starts.log', JSON.stringify({ restart: process.env.IMP_RESTART || null, supervisor: process.env.IMP_SUPERVISOR }) + '\\n');
http.createServer((req, res) => res.end('{}')).listen(port, '127.0.0.1', () => {
  if (fs.existsSync('restart-once')) {
    fs.rmSync('restart-once');
    setTimeout(() => process.exit(75), 200);
  }
});
`;

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

async function fakeBot(token = 'un-jeton'): Promise<Layout> {
  const dir = mkdtempSync(join(tmpdir(), 'imp-sup-'));
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'src', 'index.js'), FAKE_BOT);
  writeFileSync(join(dir, 'package.json'), '{"name":"interactive-music-player"}');
  writeFileSync(join(dir, '.env'), `DISCORD_TOKEN=${token}\nPORT=${await freePort()}\n`);
  return {
    origin: 'chosen',
    codeRoot: dir,
    workDir: dir,
    heavyDir: null,
    node: { command: process.execPath, env: {} },
  };
}

class FakeHost implements Host {
  phases: Phase[] = [];
  dashboards: Array<string | null> = [];
  exited = false;
  launcher = false;
  publish(_s: unknown, phase: Phase): void {
    this.phases.push(phase);
  }
  showLauncher(): void {
    this.launcher = true;
  }
  hideLauncher(): void {
    this.launcher = false;
  }
  launcherVisible(): boolean {
    return this.launcher;
  }
  showDashboard(url: string | null): void {
    this.dashboards.push(url);
  }
  dashboardWaiting(): boolean {
    return true;
  }
  dashboardOpen(): boolean {
    return true;
  }
  closeDashboard(): void {}
  openExternal(): void {}
  openPath(): void {}
  async pickFolder(): Promise<string | null> {
    return null;
  }
  exit(): void {
    this.exited = true;
  }
}

async function until(test: () => boolean, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error('délai dépassé');
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** Les lancements notés par le faux bot. */
function starts(layout: Layout): Array<{ restart: string | null; supervisor: string }> {
  try {
    return readFileSync(join(layout.workDir, 'starts.log'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

let running: Supervisor | null = null;
afterEach(() => running?.killNow());

function supervise(layout: Layout, host: FakeHost): Supervisor {
  running = new Supervisor({
    host,
    resolveLayout: () => layout,
    background: false,
    deployPending: false,
    saveChosenRoot: () => {},
  });
  return running;
}

describe('Supervisor', () => {
  it('lance le bot puis charge le tableau de bord dès que le port répond', async () => {
    const layout = await fakeBot();
    const host = new FakeHost();
    const sup = supervise(layout, host);
    sup.start();
    expect(host.dashboards[0]).toBeNull(); // page d'attente aussitôt
    await until(() => sup.getPhase() === 'running' && host.dashboards.length > 1);
    expect(host.dashboards.at(-1)).toMatch(/^http:\/\/localhost:\d+\/$/);
    expect(starts(layout)).toEqual([{ restart: null, supervisor: 'desktop' }]);
  });

  it('relance le bot qui sort en 75, avec IMP_RESTART', async () => {
    const layout = await fakeBot();
    writeFileSync(join(layout.workDir, 'restart-once'), '');
    const host = new FakeHost();
    const sup = supervise(layout, host);
    sup.start();
    await until(() => starts(layout).length === 2 && sup.getPhase() === 'running');
    expect(starts(layout).map((s) => s.restart)).toEqual([null, '1']);
  });

  it("sans jeton, ouvre l'assistant au lieu de lancer le bot", async () => {
    const layout = await fakeBot('your_bot_token_here');
    const host = new FakeHost();
    const sup = supervise(layout, host);
    sup.start();
    await until(() => sup.getPhase() === 'setup');
    expect(sup.getSnapshot().screen).toBe('setup');
    expect(host.launcher).toBe(true);
  });

  it('quit(then) arrête le bot puis appelle then au lieu de quitter', async () => {
    const layout = await fakeBot();
    const host = new FakeHost();
    const sup = supervise(layout, host);
    sup.start();
    await until(() => sup.getPhase() === 'running');
    let installed = false;
    sup.quit(() => (installed = true));
    await until(() => installed);
    expect(host.exited).toBe(false);
  });
});
