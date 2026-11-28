import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasToken, parseLine, PLACEHOLDER_TOKEN, readEnv, setEnvValues } from '../src/main/envFile';

const temp = (): string => join(mkdtempSync(join(tmpdir(), 'imp-env-')), '.env');

describe('parseLine', () => {
  it('lit une paire simple, entre guillemets ou avec un commentaire', () => {
    expect(parseLine('PORT=3000')).toEqual(['PORT', '3000']);
    expect(parseLine('NAME="a b # c"')).toEqual(['NAME', 'a b # c']);
    expect(parseLine("NAME='x'")).toEqual(['NAME', 'x']);
    expect(parseLine('PORT=3000 # le port')).toEqual(['PORT', '3000']);
    expect(parseLine('export HOST=0.0.0.0')).toEqual(['HOST', '0.0.0.0']);
  });

  it('ignore commentaires, lignes vides et clés invalides', () => {
    expect(parseLine('# PORT=1')).toBeNull();
    expect(parseLine('   ')).toBeNull();
    expect(parseLine('pas une paire')).toBeNull();
    expect(parseLine('MA CLE=1')).toBeNull();
  });
});

describe('readEnv / setEnvValues', () => {
  it('un fichier absent vaut un fichier vide', () => {
    expect(readEnv(temp()).size).toBe(0);
  });

  it('lit un fichier avec BOM et fins de ligne Windows', () => {
    const file = temp();
    writeFileSync(file, '\ufeffDISCORD_TOKEN=abc\r\nPORT=4000\r\n');
    const values = readEnv(file);
    expect(values.get('DISCORD_TOKEN')).toBe('abc');
    expect(values.get('PORT')).toBe('4000');
  });

  it('remplace sur place, ajoute à la fin et garde les commentaires', () => {
    const file = temp();
    writeFileSync(file, '# Jeton\nDISCORD_TOKEN=old\n\nPORT=3000\n');
    setEnvValues(file, [
      ['DISCORD_TOKEN', 'new'],
      ['DISCORD_CLIENT_ID', '42'],
    ]);
    expect(readFileSync(file, 'utf8')).toBe('# Jeton\nDISCORD_TOKEN=new\n\nPORT=3000\nDISCORD_CLIENT_ID=42\n');
  });

  it('crée le fichier et ne réécrit pas de BOM', () => {
    const file = temp();
    setEnvValues(file, [['DISCORD_TOKEN', 't']]);
    expect(readFileSync(file, 'utf8')).toBe('DISCORD_TOKEN=t\n');
  });
});

describe('hasToken', () => {
  it("refuse l'absence, le vide et le jeton d'exemple", () => {
    expect(hasToken(new Map())).toBe(false);
    expect(hasToken(new Map([['DISCORD_TOKEN', '  ']]))).toBe(false);
    expect(hasToken(new Map([['DISCORD_TOKEN', PLACEHOLDER_TOKEN]]))).toBe(false);
    expect(hasToken(new Map([['DISCORD_TOKEN', 'abc']]))).toBe(true);
  });
});
