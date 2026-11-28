import { describe, expect, it } from 'vitest';
import { isExternalLink, lastLines, webAddress } from '../src/main/links';

describe('links', () => {
  it('ne laisse sortir que le web et le courriel', () => {
    expect(isExternalLink('https://example.com/a')).toBe(true);
    expect(isExternalLink('mailto:a@b.c')).toBe(true);
    expect(isExternalLink('file:///C:/Windows/system32/calc.exe')).toBe(false);
    expect(isExternalLink('ms-settings:privacy')).toBe(false);
    expect(isExternalLink('javascript:alert(1)')).toBe(false);
    expect(isExternalLink('pas une adresse')).toBe(false);
  });

  it('normalise une adresse web', () => {
    expect(webAddress(' https://imp.example.com/ ')).toBe('https://imp.example.com');
    expect(webAddress('ftp://x')).toBe('');
    expect(webAddress('localhost:3000')).toBe('');
  });

  it('garde les dernières lignes sans couleurs', () => {
    expect(lastLines('\u001b[31mun\u001b[0m\n\ndeux\ntrois\n', 2)).toBe('deux\ntrois');
    expect(lastLines('\n  \n', 3)).toBeNull();
  });
});
