/**
 * Reprise des données d'une copie du code.
 *
 * Jusqu'à la 0.5.0, l'assistant savait « utiliser une installation
 * existante » : l'application installée lançait alors un clone du dépôt, avec
 * son `.env` et son `data\`, et restait liée à du code en cours d'écriture.
 * Elle ne lance plus que le bot livré avec elle ; les données du clone sont
 * reprises une fois, au premier lancement de cette version.
 *
 *  1. `.env` et `data\` sont **copiés** dans un dossier provisoire du dossier
 *     léger, et les imports et téléchargements dans le dossier des fichiers,
 *     puis vérifiés. Le clone n'est jamais modifié ;
 *  2. ce que le dossier léger contenait déjà — un essai d'avant le choix du
 *     clone — est rangé dans `before-adoption-…`, jamais effacé ;
 *  3. les copies prennent sa place par renommage.
 *
 * Une reprise interrompue se refait entière : le réglage `botRoot` n'est effacé
 * qu'ensuite, par l'appelant.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { HEAVY_ENTRIES, verify, walk } from './migration';

export interface AdoptionFolders {
  /** Le clone que l'application lançait. */
  clone: string;
  light: string;
  heavy: string;
}

export interface AdoptionReport {
  files: number;
  /** Où ont été rangées les données que le dossier léger avait déjà, s'il y en avait. */
  backup: string | null;
}

/** Ce qui ne se reprend pas : le cache se reconstruit, le journal est déjà commun. */
const SKIPPED = [...HEAVY_ENTRIES, 'logs'];

function copyChecked(from: string, to: string, files: string[]): void {
  for (const file of files) {
    const target = join(to, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(from, file), target);
  }
  verify(from, to, files);
}

/**
 * Les playlists et la file retiennent les imports par leur chemin absolu, dans
 * le clone. Le bot livré refuse de lire hors de ses dossiers : les chemins sont
 * réécrits vers les copies. (src/utils/relocate.ts ne le ferait pas, puisque
 * l'original existe toujours.)
 */
function repoint(dir: string, files: string[], moves: Array<[from: string, to: string]>): void {
  const same = (a: string, b: string): boolean =>
    process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  let changed = false;
  const visit = (value: unknown): unknown => {
    if (typeof value === 'string') {
      for (const [from, to] of moves) {
        const prefix = from + sep;
        if (same(value.slice(0, prefix.length), prefix)) {
          changed = true;
          return join(to, value.slice(prefix.length));
        }
      }
      return value;
    }
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, visit(inner)]));
    }
    return value;
  };
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const path = join(dir, file);
    changed = false;
    let next: unknown;
    try {
      next = visit(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      continue; // fichier abîmé : copié tel quel, le bot sait s'en défendre
    }
    if (changed) writeFileSync(path, JSON.stringify(next, null, 2));
  }
}

export function adoptClone(f: AdoptionFolders, progress: (caption: string) => void = () => {}): AdoptionReport {
  const data = join(f.clone, 'data');
  const staging = join(f.light, 'adoption.tmp');
  let files = 0;

  progress('Copie des réglages et des playlists…');
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const light = walk(data).filter((file) => !SKIPPED.includes(file.split(/[\\/]/)[0]));
  copyChecked(data, join(staging, 'data'), light);
  files += light.length;
  if (existsSync(join(f.clone, '.env'))) {
    copyChecked(f.clone, staging, ['.env']);
    files += 1;
  }

  for (const name of ['uploads', 'downloads']) {
    progress(`Copie de ${name}…`);
    const missing = walk(join(data, name)).filter((file) => !existsSync(join(f.heavy, name, file)));
    copyChecked(join(data, name), join(f.heavy, name), missing);
    files += missing.length;
  }

  repoint(join(staging, 'data'), light, [
    [join(data, 'uploads'), join(f.heavy, 'uploads')],
    [join(data, 'downloads'), join(f.heavy, 'downloads')],
  ]);

  progress('Mise en place…');
  let backup: string | null = null;
  for (const entry of readdirSync(staging)) {
    const current = join(f.light, entry);
    if (existsSync(current)) {
      backup ??= join(f.light, `before-adoption-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      mkdirSync(backup, { recursive: true });
      renameSync(current, join(backup, entry));
    }
    renameSync(join(staging, entry), current);
  }
  rmSync(staging, { recursive: true, force: true });
  return { files, backup };
}
