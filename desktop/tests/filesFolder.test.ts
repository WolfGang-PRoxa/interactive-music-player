import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTarget, moveFiles } from '../src/main/filesFolder';

function put(file: string, text: string): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
}

function filled(): string {
  const dir = mkdtempSync(join(tmpdir(), 'imp-files-'));
  put(join(dir, 'uploads', '3f2a9b1c4d5e-titre.mp3'), 'musique');
  put(join(dir, 'downloads', 'album', 'piste.flac'), 'flac');
  put(join(dir, 'cache', 'abc.128.opus'), 'cache');
  put(join(dir, 'Chromium', 'Local State'), '{}');
  return dir;
}

describe('dossier des fichiers', () => {
  it('refuse le même dossier, un dossier imbriqué, un dossier déjà occupé', () => {
    const from = filled();
    expect(checkTarget(from, from)).toBe('same');
    expect(checkTarget(from, join(from, 'sous-dossier'))).toBe('inside');
    expect(checkTarget(join(from, 'uploads'), from)).toBe('inside');
    const busy = mkdtempSync(join(tmpdir(), 'imp-busy-'));
    mkdirSync(join(busy, 'uploads'));
    expect(checkTarget(from, busy)).toBe('not_empty');
  });

  it('accepte un dossier qui contient autre chose', () => {
    const from = filled();
    const music = mkdtempSync(join(tmpdir(), 'imp-music-'));
    put(join(music, 'ma-musique.mp3'), 'x');
    expect(checkTarget(from, music)).toBeNull();
    expect(checkTarget(from, join(music, 'nouveau'))).toBeNull();
  });

  it('déplace imports et téléchargements, laisse le cache et ce qui ne le regarde pas', () => {
    const from = filled();
    const to = join(mkdtempSync(join(tmpdir(), 'imp-to-')), 'IMP');
    const report = moveFiles(from, to);
    expect(report.files).toBe(2);
    expect(readFileSync(join(to, 'uploads', '3f2a9b1c4d5e-titre.mp3'), 'utf8')).toBe('musique');
    expect(readFileSync(join(to, 'downloads', 'album', 'piste.flac'), 'utf8')).toBe('flac');
    expect(existsSync(join(from, 'uploads'))).toBe(false);
    expect(existsSync(join(from, 'downloads'))).toBe(false);
    expect(existsSync(join(from, 'cache'))).toBe(false);
    expect(existsSync(join(to, 'cache'))).toBe(false);
    // Le cache de Chromium reste dans le dossier par défaut.
    expect(existsSync(join(from, 'Chromium', 'Local State'))).toBe(true);
  });

  it('ne touche à rien si la destination est déjà occupée', () => {
    const from = filled();
    const to = mkdtempSync(join(tmpdir(), 'imp-to-'));
    put(join(to, 'downloads', 'autre.mp3'), 'autre');
    expect(() => moveFiles(from, to)).toThrow(/already exists/);
    // uploads avait été déplacé avant l'échec : il revient.
    expect(readFileSync(join(from, 'uploads', '3f2a9b1c4d5e-titre.mp3'), 'utf8')).toBe('musique');
    expect(existsSync(join(to, 'uploads'))).toBe(false);
    expect(existsSync(join(from, 'cache', 'abc.128.opus'))).toBe(true);
  });

  it('un dossier sans fichiers se déplace aussi', () => {
    const from = mkdtempSync(join(tmpdir(), 'imp-empty-'));
    const to = join(mkdtempSync(join(tmpdir(), 'imp-to-')), 'IMP');
    expect(moveFiles(from, to)).toEqual({ files: 0, bytes: 0 });
    expect(existsSync(to)).toBe(true);
  });
});
