import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adoptClone, type AdoptionFolders } from '../src/main/cloneAdoption';

function put(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
const read = (...parts: string[]): string => readFileSync(join(...parts), 'utf8');

/** Un clone utilisé par l'application, avec un import dans une playlist. */
function clone(): AdoptionFolders {
  const root = mkdtempSync(join(tmpdir(), 'imp-adopt-'));
  const f = { clone: join(root, 'clone'), light: join(root, 'light'), heavy: join(root, 'heavy') };
  put(join(f.clone, '.env'), 'DISCORD_TOKEN=clone\n');
  put(
    join(f.clone, 'data', 'playlists.json'),
    JSON.stringify([
      { url: join(f.clone, 'data', 'uploads', 'son.mp3') },
      { url: 'https://youtu.be/x' },
      { url: join(f.clone, 'data', 'uploads-autre', 'x.mp3') },
    ]),
  );
  put(join(f.clone, 'data', 'abime.json'), '{ abîmé');
  put(join(f.clone, 'data', 'uploads', 'son.mp3'), 'musique');
  put(join(f.clone, 'data', 'cache', 'c.opus'), 'cache');
  put(join(f.clone, 'data', 'logs', 'l.log'), 'journal');
  put(join(f.clone, 'src', 'index.ts'), '');
  return f;
}

describe('cloneAdoption', () => {
  it('copie la configuration, les données et les imports, sans toucher au clone', () => {
    const f = clone();
    const report = adoptClone(f);
    expect(report).toEqual({ files: 4, backup: null });
    expect(read(f.light, '.env')).toContain('clone');
    expect(read(f.light, 'data', 'abime.json')).toBe('{ abîmé');
    expect(read(f.heavy, 'uploads', 'son.mp3')).toBe('musique');
    expect(existsSync(join(f.light, 'data', 'logs'))).toBe(false);
    expect(existsSync(join(f.heavy, 'cache'))).toBe(false);
    expect(existsSync(join(f.light, 'src'))).toBe(false);
    expect(readdirSync(f.light).sort()).toEqual(['.env', 'data']);
    expect(read(f.clone, 'data', 'uploads', 'son.mp3')).toBe('musique');
    expect(read(f.clone, 'data', 'playlists.json')).toContain('clone');
  });

  it('les playlists désignent les imports copiés, le reste ne change pas', () => {
    const f = clone();
    adoptClone(f);
    expect(JSON.parse(read(f.light, 'data', 'playlists.json'))).toEqual([
      { url: join(f.heavy, 'uploads', 'son.mp3') },
      { url: 'https://youtu.be/x' },
      { url: join(f.clone, 'data', 'uploads-autre', 'x.mp3') },
    ]);
  });

  it("range ce que l'application avait déjà, sans l'effacer", () => {
    const f = clone();
    put(join(f.light, '.env'), 'DISCORD_TOKEN=ancien\n');
    put(join(f.light, 'data', 'playlists.json'), '["ancienne"]');
    put(join(f.light, 'desktop.json'), '{}');
    const { backup } = adoptClone(f);
    expect(backup).not.toBeNull();
    expect(read(backup!, '.env')).toContain('ancien');
    expect(read(backup!, 'data', 'playlists.json')).toBe('["ancienne"]');
    expect(read(f.light, '.env')).toContain('clone');
    expect(existsSync(join(f.light, 'desktop.json'))).toBe(true);
  });

  it('se refait après une interruption', () => {
    const f = clone();
    put(join(f.light, 'adoption.tmp', 'data', 'reste.json'), '1');
    adoptClone(f);
    expect(existsSync(join(f.light, 'data', 'reste.json'))).toBe(false);
    expect(existsSync(join(f.light, 'adoption.tmp'))).toBe(false);
  });
});
