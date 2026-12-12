/**
 * logCore — Le journal sur disque, sans dépendance au reste de l'application.
 *
 * Partagé par le bot (utils/logger.js) et par l'application de bureau
 * (desktop/src/main/journal.ts, qui charge ce fichier tel quel) : les deux
 * écrivent dans le même fichier, `logs/interactive-music-player.log`, selon le
 * standard « Erreurs et logs » des applications de l'auteur :
 *
 *  - une ligne par entrée : date, niveau, version, partie de l'application,
 *    message — `2026-12-11 15:02:11.042 ERROR v0.2.0 [bot] …` ;
 *  - environ 1 Mo par fichier, trois fichiers en rotation :
 *    `interactive-music-player.log`, `.1.log`, `.2.log` ;
 *  - jamais de jeton, de mot de passe ni de clé, et le dossier personnel
 *    remplacé par `%USERPROFILE%` (voir `redact`).
 *
 * Deux processus écrivent dans le même fichier : la taille est relue avant
 * chaque écriture, et non gardée en mémoire, pour que la rotation faite par
 * l'un soit vue par l'autre.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const util = require('util');

const BASE_NAME = 'interactive-music-player';
const MAX_BYTES = 1024 * 1024;
/** Fichiers conservés au total : le courant et deux anciens. */
const FILE_COUNT = 3;
const MAX_MESSAGE = 16 * 1024;

const pad = (n) => String(n).padStart(2, '0');

/**
 * Date locale lisible, à la milliseconde : 2026-12-11 15:02:11.042.
 *
 * Les millisecondes servent à mesurer le démarrage sur la machine de
 * l'utilisateur : à la seconde près, ses étapes ne se distinguaient pas.
 */
function formatDate(date = new Date()) {
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.` +
    String(date.getMilliseconds()).padStart(3, '0')
  );
}

/** Texte d'un argument : une erreur garde sa pile, un objet est décrit sur une ligne. */
function describe(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) {
    const stack = value.stack || `${value.name}: ${value.message}`;
    return value.code && !stack.includes(String(value.code)) ? `${stack} (code ${value.code})` : stack;
  }
  if (value === null || value === undefined || typeof value !== 'object') return String(value);
  try {
    return util.inspect(value, { depth: 2, colors: false, breakLength: Infinity });
  } catch (e) {
    return String(value);
  }
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Noms de variables d'environnement dont la valeur est un secret. */
const SECRET_NAME = /(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY)/i;

/**
 * Les valeurs secrètes d'un environnement : celles des variables dont le nom
 * le dit (`DISCORD_TOKEN`, `CLIENT_SECRET`…). Masquées telles quelles, quel
 * que soit leur format : c'est la seule protection sûre pour un jeton qui ne
 * ressemble à rien de connu.
 *
 * @param {NodeJS.ProcessEnv} env
 * @returns {string[]}
 */
function secretsFromEnv(env = process.env) {
  const values = [];
  for (const [name, value] of Object.entries(env)) {
    if (!SECRET_NAME.test(name) || typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed.length >= 8) values.push(trimmed);
  }
  return values;
}

/**
 * Retire du texte ce qui ne doit jamais être écrit dans le journal.
 *
 * @param {string} text
 * @param {{ home?: string, secrets?: string[] }} [options]
 *   `home` : dossier personnel, remplacé par `%USERPROFILE%` pour ne pas
 *   révéler le nom de l'utilisateur ; `secrets` : valeurs connues à masquer
 *   telles quelles.
 */
function redact(text, { home, secrets = [] } = {}) {
  let out = String(text);
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 8) out = out.split(secret).join('***');
  }
  if (home) {
    const variants = new Set([home, home.replace(/\\/g, '/'), home.replace(/\//g, '\\')]);
    for (const variant of variants) {
      if (variant.length > 3) out = out.replace(new RegExp(escapeRegExp(variant), 'gi'), '%USERPROFILE%');
    }
  }
  return (
    out
      // Jetons de bot Discord : trois morceaux séparés par des points.
      .replace(/\b[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6,7}\.[A-Za-z0-9_-]{27,40}\b/g, '***')
      // Jetons GitHub (classiques, à portée fine, OAuth, applications).
      .replace(/\bgithub_pat_[A-Za-z0-9_]{10,}/g, 'github_pat_***')
      .replace(/\bgh[pousr]_[A-Za-z0-9]{10,}/g, (match) => `${match.slice(0, 4)}***`)
      // Jetons JWT, et jetons de tunnel Cloudflare (JSON en base64, sans point).
      .replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, 'eyJ***')
      .replace(/\beyJ[A-Za-z0-9+/_-]{40,}={0,2}/g, 'eyJ***')
      // En-têtes et schémas d'autorisation.
      .replace(/\b(authorization["']?\s*[:=]\s*["']?)(?:(?:bearer|bot|token|basic)\s+)?[^\s"',}]+/gi, '$1***')
      .replace(/\b(bearer|bot|token)\s+[A-Za-z0-9._~+/=-]{20,}/gi, '$1 ***')
      // Paramètres sensibles dans une adresse.
      .replace(
        /([?&#](?:access_token|refresh_token|id_token|token|code|state|key|secret|password|client_secret)=)[^&\s#"']+/gi,
        '$1***',
      )
      // Affectations du type DISCORD_TOKEN=… (lignes d'un .env recopiées).
      .replace(/\b([A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_?KEY)[A-Z0-9_]*\s*=\s*)[^\s"']+/g, '$1***')
      // Champs sensibles dans du JSON ou un objet décrit.
      .replace(
        /(["']?\b(?:token|access_token|refresh_token|id_token|key|salt|secret|client_secret|password)\b["']?\s*:\s*)(["'])(?:(?!\2).)*\2/gi,
        '$1$2***$2',
      )
  );
}

/** Niveaux écrits dans le fichier. `success` est un `info` distingué à l'affichage. */
const FILE_LEVEL = { debug: 'DEBUG', info: 'INFO', success: 'INFO', warn: 'WARN', error: 'ERROR' };

/** Une ligne du journal : date, niveau, version, partie de l'application, message. */
function formatLine({ date = new Date(), level = 'info', version = '?', scope = '', message = '' }) {
  let text = String(message);
  if (text.length > MAX_MESSAGE) text = `${text.slice(0, MAX_MESSAGE)}… (truncated)`;
  // Suite d'un message sur plusieurs lignes : décalée, pour que chaque entrée
  // commence par sa date.
  text = text.replace(/\r?\n/g, '\n    ');
  const name = FILE_LEVEL[String(level).toLowerCase()] || String(level).toUpperCase();
  const where = scope ? ` [${scope}]` : '';
  return `${formatDate(date)} ${name.padEnd(5)} v${version}${where} ${text}\n`;
}

/** Nom du fichier de rang `index` : interactive-music-player.log, .1.log, .2.log. */
function rotatedName(base, index) {
  return index === 0 ? `${base}.log` : `${base}.${index}.log`;
}

/**
 * Fichier journal avec rotation : au-delà de `maxBytes`, le fichier courant
 * devient `.1.log`, `.1.log` devient `.2.log`, et le plus ancien disparaît.
 * Écriture synchrone : la dernière ligne est sur le disque même si le
 * processus s'arrête brutalement juste après.
 *
 * @param {{ dir: string, base?: string, maxBytes?: number, files?: number }} options
 */
function createLogFile({ dir, base = BASE_NAME, maxBytes = MAX_BYTES, files = FILE_COUNT }) {
  const file = path.join(dir, rotatedName(base, 0));
  let ready = false;

  function rotate() {
    for (let index = files - 1; index >= 1; index--) {
      const from = path.join(dir, rotatedName(base, index - 1));
      const to = path.join(dir, rotatedName(base, index));
      try {
        if (index === files - 1) fs.rmSync(to, { force: true });
        fs.renameSync(from, to);
      } catch (e) {
        // fichier absent, ou déjà décalé par l'autre processus
      }
    }
  }

  function currentSize() {
    try {
      return fs.statSync(file).size;
    } catch (e) {
      return 0;
    }
  }

  return {
    file,
    dir,
    /** Ajoute du texte (une ou plusieurs lignes complètes). Rend faux si le disque refuse. */
    write(text) {
      try {
        if (!ready) {
          fs.mkdirSync(dir, { recursive: true });
          ready = true;
        }
        const size = currentSize();
        if (size > 0 && size + Buffer.byteLength(text) > maxBytes) rotate();
        fs.appendFileSync(file, text, 'utf8');
        return true;
      } catch (e) {
        // Disque plein ou fichier verrouillé : rien de plus à journaliser sans boucler.
        ready = false;
        return false;
      }
    },
    /** Les `count` dernières lignes, en remontant dans les fichiers plus anciens s'il le faut. */
    tail(count) {
      const lines = [];
      for (let index = 0; index < files && lines.length < count; index++) {
        let text;
        try {
          text = fs.readFileSync(path.join(dir, rotatedName(base, index)), 'utf8');
        } catch (e) {
          break;
        }
        lines.unshift(
          ...text
            .split(/\r?\n/)
            .filter(Boolean)
            .slice(-(count - lines.length)),
        );
      }
      return lines;
    },
  };
}

/**
 * Les journaux des versions 0.1.0 et avant : un fichier par lancement
 * (`2026-11-28_19-20-00.log`), `latest.log`, et la sortie brute du bot
 * (`desktop-process.log`). Supprimés une fois : le journal en rotation les
 * remplace.
 *
 * @param {string} dir
 * @returns {number} Fichiers supprimés
 */
function removeLegacyLogs(dir) {
  let removed = 0;
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (e) {
    return 0;
  }
  for (const name of names) {
    if (
      !/^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.log$/.test(name) &&
      name !== 'latest.log' &&
      name !== 'desktop-process.log'
    )
      continue;
    try {
      fs.unlinkSync(path.join(dir, name));
      removed++;
    } catch (e) {}
  }
  return removed;
}

module.exports = {
  BASE_NAME,
  MAX_BYTES,
  FILE_COUNT,
  formatDate,
  describe,
  secretsFromEnv,
  redact,
  formatLine,
  rotatedName,
  createLogFile,
  removeLegacyLogs,
};
