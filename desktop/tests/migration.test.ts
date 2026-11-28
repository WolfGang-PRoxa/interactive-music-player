import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runValueCommand, pointsElsewhere } from '../src/main/autostart';
import {
  hasLegacyCopy,
  legacyBotRoot,
  MARKER,
  migrate,
  needsMigration,
  removeLegacyCopy,
  type MigrationFolders,
} from '../src/main/migration';

function put(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** Un dossier de 0.0.7 fictif, avec tout ce qu'il contenait. */
function legacyInstall(): MigrationFolders {
  const root = mkdtempSync(join(tmpdir(), 'imp-mig-'));
  const f = { legacy: join(root, 'legacy'), light: join(root, 'light'), heavy: join(root, 'heavy') };
  const bot = join(f.legacy, 'bot');
  put(join(bot, '.env'), 'DISCORD_TOKEN=abc\nPORT=3000\n');
  put(join(bot, 'data', 'playlists.json'), '[{"name":"Soirée"}]');
  put(join(bot, 'data', 'settings.json'), '{"volume":40}');
  put(join(bot, 'data', 'logs', 'latest.log'), 'journal');
  put(join(bot, 'data', 'cache', 'abc.opus'), 'x'.repeat(5000));
  put(join(bot, 'data', 'uploads', 'son.mp3'), 'y'.repeat(300));
  put(join(bot, 'src', 'index.js'), '');
  put(join(bot, 'node_modules', 'discord.js', 'index.js'), '');
  put(join(bot, 'versions', 'v0.0.5', 'src', 'index.js'), '');
  put(join(f.legacy, 'runtime', 'node.exe'), 'node');
  put(join(f.legacy, 'settings.json'), JSON.stringify({ botRoot: 'D:\\prog\\imp' }));
  return f;
}

describe('migration', () => {
  it('rien à faire sans 0.0.7', () => {
    const root = mkdtempSync(join(tmpdir(), 'imp-mig-'));
    const f = { legacy: join(root, 'x'), light: join(root, 'l'), heavy: join(root, 'h') };
    expect(needsMigration(f)).toBe(false);
    expect(migrate(f)).toBeNull();
    expect(existsSync(f.light)).toBe(false);
  });

  it('copie le léger, déplace le lourd, puis fait le ménage', () => {
    const f = legacyInstall();
    const captions: string[] = [];
    const report = migrate(f, (c) => captions.push(c));
    expect(report).not.toBeNull();

    expect(readFileSync(join(f.light, '.env'), 'utf8')).toContain('DISCORD_TOKEN=abc');
    expect(readFileSync(join(f.light, 'data', 'playlists.json'), 'utf8')).toBe('[{"name":"Soirée"}]');
    expect(existsSync(join(f.light, 'data', 'logs', 'latest.log'))).toBe(true);
    expect(existsSync(join(f.light, 'data', 'cache'))).toBe(false);
    expect(readFileSync(join(f.heavy, 'cache', 'abc.opus'), 'utf8')).toHaveLength(5000);
    expect(existsSync(join(f.heavy, 'uploads', 'son.mp3'))).toBe(true);

    // Sauvegarde gardée, code supprimé.
    expect(existsSync(join(f.legacy, 'bot', '.env'))).toBe(true);
    expect(existsSync(join(f.legacy, 'bot', 'data', 'playlists.json'))).toBe(true);
    for (const gone of ['bot/src', 'bot/node_modules', 'bot/versions', 'runtime']) {
      expect(existsSync(join(f.legacy, gone))).toBe(false);
    }

    expect(JSON.parse(readFileSync(join(f.light, MARKER), 'utf8')).files).toBe(report!.files);
    expect(report!.files).toBe(6);
    expect(captions[0]).toMatch(/Copie/);
    expect(needsMigration(f)).toBe(false);
    expect(migrate(f)).toBeNull();
  });

  it("n'écrase jamais ce qui existe déjà à l'arrivée", () => {
    const f = legacyInstall();
    put(join(f.light, '.env'), 'DISCORD_TOKEN=nouveau\n');
    put(join(f.light, 'data', 'playlists.json'), '[]');
    const report = migrate(f)!;
    expect(readFileSync(join(f.light, '.env'), 'utf8')).toBe('DISCORD_TOKEN=nouveau\n');
    expect(readFileSync(join(f.light, 'data', 'playlists.json'), 'utf8')).toBe('[]');
    expect(report.kept).toBe(2);
  });

  it('une copie qui échoue ne supprime rien et ne pose pas de marqueur', () => {
    const f = legacyInstall();
    // Un fichier là où la copie veut un dossier : la copie de logs échoue.
    put(join(f.light, 'data', 'logs'), 'pas un dossier');
    expect(() => migrate(f)).toThrow();
    expect(existsSync(join(f.light, MARKER))).toBe(false);
    expect(existsSync(join(f.legacy, 'bot', 'node_modules'))).toBe(true);
    expect(existsSync(join(f.legacy, 'bot', 'data', 'cache', 'abc.opus'))).toBe(true);
    expect(needsMigration(f)).toBe(true);
  });

  it('reprend le dossier choisi dans l’assistant', () => {
    const f = legacyInstall();
    expect(legacyBotRoot(f.legacy)).toBe('D:\\prog\\imp');
    expect(legacyBotRoot(join(f.legacy, 'absent'))).toBeNull();
  });

  it("l'ancienne copie ne se supprime qu'après la reprise", () => {
    const f = legacyInstall();
    expect(hasLegacyCopy(f)).toBe(false);
    expect(() => removeLegacyCopy(f)).toThrow(/pas encore/);
    expect(existsSync(f.legacy)).toBe(true);
    migrate(f);
    expect(hasLegacyCopy(f)).toBe(true);
    removeLegacyCopy(f);
    expect(existsSync(f.legacy)).toBe(false);
    expect(hasLegacyCopy(f)).toBe(false);
  });
});

describe('démarrage avec la session de la 0.0.7', () => {
  const output = [
    '',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
    '    Interactive Music Player    REG_SZ    "C:\\Users\\r\\AppData\\Local\\Interactive Music Player\\Interactive Music Player.exe" --background',
    '',
  ].join('\r\n');

  it('lit la commande de la valeur Run', () => {
    expect(runValueCommand(output)).toBe(
      '"C:\\Users\\r\\AppData\\Local\\Interactive Music Player\\Interactive Music Player.exe" --background',
    );
    expect(runValueCommand(output, 'Autre')).toBeNull();
  });

  it("reconnaît une entrée qui vise l'ancien programme", () => {
    const command = runValueCommand(output)!;
    const next = 'C:\\Users\\r\\AppData\\Local\\Programs\\interactive-music-player\\Interactive Music Player.exe';
    expect(pointsElsewhere(command, next)).toBe(true);
    expect(pointsElsewhere(`"${next}" --background`, next)).toBe(false);
  });
});
