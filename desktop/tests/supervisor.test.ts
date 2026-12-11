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
fs.appendFileSync('starts.log', JSON.stringify({ restart: process.env.IMP_RESTART || null, supervisor: process.env.IMP_SUPERVISOR, heavy: process.env.IMP_HEAVY_DIR || null }) + '\\n');
console.error('sortie brute du bot');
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
    logDir: join(dir, 'logs'),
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
function starts(layout: Layout): Array<{ restart: string | null; supervisor: string; heavy?: string | null }> {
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
    expect(starts(layout)).toEqual([{ restart: null, supervisor: 'desktop', heavy: null }]);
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

  it('déplace le dossier des fichiers avant de relancer, et le passe au bot', async () => {
    const layout = await fakeBot();
    writeFileSync(join(layout.workDir, 'restart-once'), '');
    const host = new FakeHost();
    let heavy: string | null = null;
    let pending = false;
    const moves: string[] = [];
    running = new Supervisor({
      host,
      resolveLayout: () => ({ ...layout, heavyDir: heavy }),
      background: false,
      deployPending: false,
      saveChosenRoot: () => {},
      filesMove: {
        pending: () => pending,
        run: async (progress) => {
          progress('Déplacement de uploads…');
          moves.push(`moved while ${starts(layout).length} start(s)`);
          heavy = '/nouveau/dossier';
          pending = false;
        },
      },
    });
    running.start();
    await until(() => starts(layout).length === 1);
    pending = true;
    await until(() => starts(layout).length === 2 && running!.getPhase() === 'running');
    expect(moves).toEqual(['moved while 1 start(s)']);
    expect(starts(layout).map((s) => s.heavy)).toEqual([null, '/nouveau/dossier']);
  });

  it('écrit la sortie brute du bot dans le journal', async () => {
    const layout = await fakeBot();
    const host = new FakeHost();
    const lines: string[] = [];
    const journal = {
      file: join(layout.workDir, 'logs', 'interactive-music-player.log'),
      info: (scope: string, ...args: unknown[]) => lines.push(`INFO ${scope} ${args.join(' ')}`),
      warn: (scope: string, ...args: unknown[]) => lines.push(`WARN ${scope} ${args.join(' ')}`),
      error: (scope: string, ...args: unknown[]) => lines.push(`ERROR ${scope} ${args.join(' ')}`),
      output: (scope: string, stream: string, chunk: Buffer | string) =>
        lines.push(`${stream === 'stderr' ? 'WARN' : 'INFO'} ${scope} ${chunk.toString().trim()}`),
      endOutput: () => {},
      redact: (text: string) => text,
      tail: () => lines.slice(-5),
    };
    running = new Supervisor({
      host,
      journal,
      resolveLayout: () => layout,
      background: false,
      deployPending: false,
      saveChosenRoot: () => {},
    });
    running.start();
    await until(() => running!.getPhase() === 'running');
    await until(() => lines.some((line) => line === 'WARN node sortie brute du bot'));
    expect(lines.some((line) => line.startsWith('INFO app Starting the bot'))).toBe(true);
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
