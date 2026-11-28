import { describe, expect, it } from 'vitest';
import { folders } from '../src/main/paths';

describe('folders', () => {
  it('Windows : APPDATA pour le léger, LOCALAPPDATA pour le lourd, jamais Documents', () => {
    const f = folders(
      'win32',
      { APPDATA: 'C:\\Users\\r\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\r\\AppData\\Local' },
      'C:\\Users\\r',
    );
    expect(f.light).toBe('C:\\Users\\r\\AppData\\Roaming\\Interactive Music Player');
    expect(f.heavy).toBe('C:\\Users\\r\\AppData\\Local\\Interactive Music Player');
    expect(f.legacy).toBe('C:\\Users\\r\\AppData\\Local\\com.wolfgangproxa.interactive-music-player');
    expect(Object.values(f).some((p) => /documents/i.test(p))).toBe(false);
  });

  it('Windows sans variables : dossiers par défaut du profil', () => {
    expect(folders('win32', {}, 'C:\\Users\\r').light).toBe('C:\\Users\\r\\AppData\\Roaming\\Interactive Music Player');
  });

  it('Linux : dossiers XDG', () => {
    expect(folders('linux', {}, '/home/r')).toEqual({
      light: '/home/r/.config/Interactive Music Player',
      heavy: '/home/r/.local/share/Interactive Music Player',
      legacy: '/home/r/.local/share/com.wolfgangproxa.interactive-music-player',
    });
    expect(folders('linux', { XDG_CONFIG_HOME: '/c', XDG_DATA_HOME: '/d' }, '/home/r').heavy).toBe(
      '/d/Interactive Music Player',
    );
  });
});
