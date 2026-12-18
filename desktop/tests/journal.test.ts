import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createJournal, loadBotModule, type LogCore } from '../src/main/journal';

const core = loadBotModule<LogCore>(resolve(__dirname, '..', '..', 'src', 'utils', 'logCore.ts'))!;

function journal(env: NodeJS.ProcessEnv = {}, secrets: () => string[] = () => []) {
  const dir = mkdtempSync(join(tmpdir(), 'imp-journal-'));
  const j = createJournal({ core, dir, version: '0.2.0', env, home: '/home/romain', secrets });
  return { j, read: () => readFileSync(join(dir, 'interactive-music-player.log'), 'utf8') };
}

describe('journal', () => {
  it('charge le cœur du bot', () => {
    expect(core).not.toBeNull();
    expect(core.BASE_NAME).toBe('interactive-music-player');
  });

  it('écrit date, niveau, version et partie, dans le fichier du standard', () => {
    const { j, read } = journal();
    j.error('app', 'Démarrage impossible', new Error('boum'));
    expect(j.file.endsWith('interactive-music-player.log')).toBe(true);
    expect(read()).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} ERROR v0\.2\.0 \[app\] Démarrage impossible Error: boum/,
    );
  });

  it('masque les secrets de l’environnement, du .env et le dossier personnel', () => {
    const { j, read } = journal({ DASHBOARD_TOKEN: 'jeton-du-tableau' }, () => ['jeton-du-bot-123']);
    j.warn('app', 'jeton-du-tableau jeton-du-bot-123 /home/romain/AppData');
    const text = read();
    expect(text).not.toContain('jeton-du-tableau');
    expect(text).not.toContain('jeton-du-bot-123');
    expect(text).toContain('%USERPROFILE%/AppData');
  });

  it('découpe la sortie d’un processus en lignes, et garde une ligne entamée', () => {
    const { j, read } = journal();
    j.output('node', 'stderr', 'Error: Cannot find module\n    at x');
    expect(read()).toContain('WARN  v0.2.0 [node] Error: Cannot find module');
    expect(read()).not.toContain('at x');
    j.output('node', 'stderr', ' (y.js:1)\n');
    expect(read()).toContain('[node]     at x (y.js:1)');
    j.output('node', 'stdout', 'fin sans retour');
    j.endOutput('node');
    expect(read()).toContain('INFO  v0.2.0 [node] fin sans retour');
  });

  it('rend les dernières lignes, sans secrets', () => {
    const { j } = journal({}, () => ['secret-du-env-1']);
    j.info('app', 'un');
    j.info('app', 'deux secret-du-env-1');
    const tail = j.tail(1);
    expect(tail).toHaveLength(1);
    expect(tail[0]).toMatch(/\[app\] deux \*\*\*$/);
  });
});
