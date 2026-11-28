/**
 * Lecture et écriture du `.env` du bot, comme dotenv le lit.
 *
 * L'application n'a besoin que de quelques clés — le jeton, le port, le jeton
 * du tableau de bord — et n'écrit que le jeton et l'identifiant de
 * l'application Discord. Elle ne réécrit jamais le fichier entier : chaque
 * ligne existante, commentaires compris, reste à sa place.
 */

import { readFileSync, writeFileSync } from 'node:fs';

/** Valeur de `.env.example` : un jeton à remplacer, pas un jeton. */
export const PLACEHOLDER_TOKEN = 'your_bot_token_here';

const KEY = /^[A-Za-z0-9_]+$/;

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function quoted(raw: string, quote: string): string | null {
  if (!raw.startsWith(quote)) return null;
  const end = raw.lastIndexOf(quote);
  return end > 0 ? raw.slice(1, end) : null;
}

/** Une ligne `CLÉ=valeur`, ou `null` pour un commentaire ou une ligne vide. */
export function parseLine(line: string): [string, string] | null {
  let trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  if (trimmed.startsWith('export ')) trimmed = trimmed.slice('export '.length);
  const equals = trimmed.indexOf('=');
  if (equals < 0) return null;
  const key = trimmed.slice(0, equals).trim();
  if (!key || !KEY.test(key)) return null;
  const raw = trimmed.slice(equals + 1).trim();
  const inner = quoted(raw, '"') ?? quoted(raw, "'");
  if (inner !== null) return [key, inner];
  const comment = raw.indexOf(' #');
  return [key, comment >= 0 ? raw.slice(0, comment).trimEnd() : raw];
}

/** Les paires du fichier ; un fichier absent vaut un fichier vide. */
export function readEnv(file: string): Map<string, string> {
  const values = new Map<string, string>();
  let text: string;
  try {
    text = stripBom(readFileSync(file, 'utf8'));
  } catch {
    return values;
  }
  for (const line of text.split(/\r?\n/)) {
    const pair = parseLine(line);
    if (pair) values.set(pair[0], pair[1]);
  }
  return values;
}

/**
 * Écrit des valeurs : celles qui existent sont remplacées sur leur ligne, les
 * autres ajoutées à la fin. Le fichier est écrit sans BOM, que dotenv lirait
 * comme une partie de la première clé.
 */
export function setEnvValues(file: string, values: Array<[string, string]>): void {
  let existing = '';
  try {
    existing = stripBom(readFileSync(file, 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const remaining = [...values];
  const lines = existing === '' ? [] : existing.replace(/\r?\n$/, '').split(/\r?\n/);
  const out = lines.map((line) => {
    const pair = parseLine(line);
    if (!pair) return line;
    const index = remaining.findIndex(([key]) => key === pair[0]);
    if (index < 0) return line;
    const [[key, value]] = remaining.splice(index, 1);
    return `${key}=${value}`;
  });
  for (const [key, value] of remaining) out.push(`${key}=${value}`);
  writeFileSync(file, `${out.join('\n')}\n`);
}

/** Un jeton est-il renseigné, autre que celui de l'exemple ? */
export function hasToken(values: Map<string, string>): boolean {
  const token = (values.get('DISCORD_TOKEN') ?? '').trim();
  return token !== '' && token !== PLACEHOLDER_TOKEN;
}
