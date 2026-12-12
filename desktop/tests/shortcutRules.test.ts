import { describe, expect, it } from 'vitest';
import {
  classify,
  enableAction,
  isPresent,
  launchesApp,
  readDesktopEntry,
  removable,
  shortcutFile,
  writeDesktopEntry,
} from '../src/main/shortcutRules';

const WIN_EXE = 'C:\\Users\\a\\AppData\\Local\\Programs\\interactive-music-player\\Interactive Music Player.exe';
const winApp = { target: WIN_EXE, args: '' };
const appImage = { target: '/home/a/Apps/interactive-music-player-0.3.1-x86_64.AppImage', args: '' };

describe('shortcutRules', () => {
  it('porte le nom de l’installeur', () => {
    expect(shortcutFile('win32')).toBe('Interactive Music Player.lnk');
    expect(shortcutFile('linux')).toBe('interactive-music-player.desktop');
  });

  it('reconnaît l’installation sans tenir compte de la casse sous Windows', () => {
    expect(launchesApp({ target: WIN_EXE.toUpperCase(), args: '' }, winApp, 'win32')).toBe(true);
    expect(launchesApp({ target: `"${WIN_EXE}"` }, winApp, 'win32')).toBe(true);
    expect(launchesApp({ target: WIN_EXE, args: '--background' }, winApp, 'win32')).toBe(false);
    expect(launchesApp({ target: appImage.target.toUpperCase() }, appImage, 'linux')).toBe(false);
  });

  it('classe un emplacement', () => {
    expect(classify({ primary: null }, winApp, 'win32')).toBe('missing');
    expect(classify({ primary: null, others: ['IMP.lnk'] }, winApp, 'win32')).toBe('other-name');
    expect(classify({ primary: { target: WIN_EXE } }, winApp, 'win32')).toBe('ok');
    expect(
      classify(
        { primary: { target: 'D:\\old\\Interactive Music Player.exe' }, primaryTargetExists: true },
        winApp,
        'win32',
      ),
    ).toBe('outdated');
    expect(
      classify(
        { primary: { target: 'D:\\old\\Interactive Music Player.exe' }, primaryTargetExists: false },
        winApp,
        'win32',
      ),
    ).toBe('broken');
    expect(classify({ primary: { target: 'C:\\Windows\\notepad.exe' } }, winApp, 'win32')).toBe('foreign');
    expect(classify({ primary: { error: 'unreadable' } }, winApp, 'win32')).toBe('foreign');
  });

  it('voit une AppImage d’une autre version comme une ancienne copie', () => {
    const old = { target: '/home/a/Apps/interactive-music-player-0.3.0-x86_64.AppImage' };
    expect(classify({ primary: old, primaryTargetExists: true }, appImage, 'linux')).toBe('outdated');
  });

  it('ne remplace jamais un autre programme', () => {
    expect(enableAction('missing')).toBe('create');
    expect(enableAction('outdated')).toBe('repair');
    expect(enableAction('broken')).toBe('repair');
    expect(enableAction('foreign')).toBe('refuse');
    expect(enableAction('ok')).toBe('none');
    expect(enableAction('other-name')).toBe('none');
    expect(removable('foreign')).toBe(false);
    expect(removable('missing')).toBe(false);
    expect(removable('ok')).toBe(true);
    expect(isPresent('ok')).toBe(true);
    expect(isPresent('other-name')).toBe(true);
    expect(isPresent('outdated')).toBe(false);
  });

  it('écrit et relit un fichier .desktop', () => {
    const target = '/home/a/My Apps/interactive-music-player.AppImage';
    const text = writeDesktopEntry({ target, icon: '/home/a/.local/share/icons/imp.png', description: 'Bot' });
    expect(text).toContain('Name=Interactive Music Player');
    expect(text).toContain('Exec="/home/a/My Apps/interactive-music-player.AppImage"');
    expect(readDesktopEntry(text)).toEqual({ target, args: '' });
    expect(launchesApp(readDesktopEntry(text), { target }, 'linux')).toBe(true);
    expect(readDesktopEntry('Exec=foo')).toHaveProperty('error');
  });
});
