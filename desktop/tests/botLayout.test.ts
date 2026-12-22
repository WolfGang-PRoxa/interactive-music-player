import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { botEnvironment, isBotRoot, resolveLayout, scriptArgs, type ResolveInput } from '../src/main/botLayout';

function botAt(dir: string, name = 'interactive-music-player', entry = 'index.js'): string {
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'src', entry), '');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name }));
  return dir;
}

function input(over: Partial<ResolveInput>): ResolveInput {
  const root = mkdtempSync(join(tmpdir(), 'imp-layout-'));
  return {
    forcedRoot: null,
    packaged: false,
    resourcesPath: join(root, 'resources'),
    repoRoot: join(root, 'repo'),
    execPath: '/opt/imp/interactive-music-player',
    light: join(root, 'light'),
    heavy: join(root, 'heavy'),
    logDir: join(root, 'light', 'logs'),
    systemNode: null,
    ...over,
  };
}

describe('botLayout', () => {
  it('reconnaît un bot à son package.json', () => {
    const root = mkdtempSync(join(tmpdir(), 'imp-bot-'));
    expect(isBotRoot(root)).toBe(false);
    botAt(root, 'autre-chose');
    expect(isBotRoot(root)).toBe(false);
    botAt(root);
    expect(isBotRoot(root)).toBe(true);
  });

  it('reconnaît aussi un clone en TypeScript (src/index.ts)', () => {
    const root = mkdtempSync(join(tmpdir(), 'imp-bot-ts-'));
    botAt(root, 'interactive-music-player', 'index.ts');
    expect(isBotRoot(root)).toBe(true);
  });

  it('lance le JavaScript compilé tel quel, et le source TypeScript à travers tsx', () => {
    const i = input({ packaged: true });
    const packaged = botAt(join(i.resourcesPath, 'bot'));
    const layout = resolveLayout(i);
    expect(scriptArgs(layout, 'index')).toEqual([join(packaged, 'src', 'index.js')]);

    const clone = botAt(mkdtempSync(join(tmpdir(), 'imp-clone-')), 'interactive-music-player', 'index.ts');
    const fromClone = resolveLayout({ ...i, packaged: false, repoRoot: clone });
    expect(scriptArgs(fromClone, 'index')).toEqual(['--import', 'tsx', join(clone, 'src', 'index.ts')]);
    expect(scriptArgs(fromClone, 'deploy-commands')).toEqual([
      '--import',
      'tsx',
      join(clone, 'src', 'deploy-commands.ts'),
    ]);
  });

  it('le bot livré tourne dans le dossier léger avec le Node d’Electron', () => {
    const i = input({ packaged: true });
    botAt(join(i.resourcesPath, 'bot'));
    const layout = resolveLayout(i);
    expect(layout).toMatchObject({
      origin: 'packaged',
      codeRoot: join(i.resourcesPath, 'bot'),
      workDir: i.light,
      heavyDir: i.heavy,
      logDir: i.logDir,
      node: { command: i.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } },
    });
  });

  it('installée, l’application ne lance que son bot, même avec IMP_BOT_ROOT', () => {
    const i = input({ packaged: true, systemNode: '/usr/bin/node' });
    botAt(join(i.resourcesPath, 'bot'));
    const clone = botAt(mkdtempSync(join(tmpdir(), 'imp-clone-')));
    expect(resolveLayout({ ...i, forcedRoot: clone })).toMatchObject({ origin: 'packaged', workDir: i.light });
  });

  it('en développement, le dépôt ou IMP_BOT_ROOT, avec le Node de la machine', () => {
    const i = input({ systemNode: '/usr/bin/node' });
    botAt(i.repoRoot);
    const other = botAt(mkdtempSync(join(tmpdir(), 'imp-other-')));
    expect(resolveLayout(i)).toMatchObject({
      origin: 'development',
      workDir: i.repoRoot,
      heavyDir: null,
      logDir: i.logDir,
      node: { command: '/usr/bin/node', env: {} },
    });
    expect(resolveLayout({ ...i, forcedRoot: other }).workDir).toBe(other);
  });

  it('IMP_BOT_ROOT invalide est une erreur, pas un repli', () => {
    expect(() => resolveLayout(input({ forcedRoot: '/nulle/part' }))).toThrow(/IMP_BOT_ROOT/);
  });

  it('sans rien à lancer, le message dit de réinstaller', () => {
    expect(() => resolveLayout(input({ packaged: true }))).toThrow(/réinstallez/);
    expect(() => resolveLayout(input({}))).toThrow(/Réinstallez/);
  });

  it("l'environnement du bot", () => {
    const i = input({ packaged: true });
    botAt(join(i.resourcesPath, 'bot'));
    const layout = resolveLayout(i);
    const env = botEnvironment(layout, { PATH: '/bin', IMP_RESTART: '1' }, { restart: false });
    expect(env).toMatchObject({
      PATH: '/bin',
      ELECTRON_RUN_AS_NODE: '1',
      AUTO_OPEN_DASHBOARD: 'false',
      IMP_SUPERVISOR: 'desktop',
      IMP_PACKAGED: '1',
      IMP_HEAVY_DIR: i.heavy,
      IMP_LOG_DIR: i.logDir,
    });
    expect(env.IMP_RESTART).toBeUndefined();
    expect(botEnvironment(layout, {}, { restart: true }).IMP_RESTART).toBe('1');

    const dev = { ...layout, origin: 'development' as const, heavyDir: null };
    const devEnv = botEnvironment(dev, { IMP_PACKAGED: '1' }, { restart: false });
    expect(devEnv.IMP_PACKAGED).toBeUndefined();
    expect(devEnv.IMP_HEAVY_DIR).toBeUndefined();
  });
});
