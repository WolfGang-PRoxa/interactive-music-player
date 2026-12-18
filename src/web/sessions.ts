/**
 * sessions — Identités Discord reconnues par le tableau de bord.
 *
 * Le jeton de `auth.js` protège le serveur, mais ne dit pas *qui* est derrière
 * le navigateur : il est unique et partagé, donc anonyme. Le partage du
 * contrôle a besoin du contraire — savoir que cet onglet-ci est Paul, pour ne
 * lui laisser que ce que le maître de session lui a accordé.
 *
 * Une session naît d'un aller-retour OAuth2 (voir oauth.js) et vit dans un
 * cookie propre, distinct de celui du jeton maître. Elle est écrite sur disque :
 * l'invité ne doit pas avoir à se réauthentifier parce que le bot a redémarré,
 * ce qui arrive à chaque changement de version.
 *
 * Ce module ne connaît aucun droit. Il répond seulement « ce cookie est Paul,
 * identifiant 123… » ; c'est `permissions.js` qui dit ce que Paul peut faire.
 */

import crypto from 'crypto';
import path from 'path';
import { writeJsonAtomic, readJsonSafe, cleanStaleTemp } from '../utils/atomicJson';
import log from '../utils/logger';
import type { Session } from '../types/web';

const COOKIE_NAME = 'dashboard_session';
const SESSIONS_FILE = path.join(process.cwd(), 'data', 'sessions.json');

/**
 * Durée de vie d'une session, en millisecondes.
 *
 * Trente jours sans se montrer et l'accès retombe : un lien ouvert une fois sur
 * le téléphone d'un invité de passage ne doit pas rester valable indéfiniment.
 * Chaque requête repousse l'échéance, une session en usage régulier ne s'éteint
 * donc jamais.
 */
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30;

/**
 * Écriture différée.
 *
 * `touch()` est appelé à chaque requête HTTP et à chaque message WebSocket —
 * plusieurs fois par seconde pendant une lecture. Réécrire le fichier à chaque
 * fois n'apporterait rien : seul l'horodatage change, et sa précision à la
 * seconde près n'intéresse personne.
 */
const SAVE_DEBOUNCE_MS = 5000;

/**
 * empreinte(sessionId) → { userId, username, displayName, avatar, createdAt, lastSeenAt }
 *
 * La clé est l'empreinte, jamais l'identifiant lui-même — voir `fingerprint`.
 *
 * Les sessions ouvertes avant ce changement sont rangées sous leur identifiant
 * en clair, qu'on ne peut pas distinguer d'une empreinte : les deux sont
 * soixante-quatre caractères hexadécimaux. Elles ne répondent donc plus, et
 * s'effacent d'elles-mêmes à l'expiration. Ceux qu'elles portaient repassent
 * une fois par la reconnaissance muette de `auth.middleware`, qui ne leur
 * demande rien de visible.
 */
let store: Record<string, Session> | null = null;
let saveTimer: NodeJS.Timeout | null = null;

function load(): Record<string, Session> {
  if (store) return store;

  cleanStaleTemp(SESSIONS_FILE);
  const raw = readJsonSafe(SESSIONS_FILE, '[Sessions]');
  const loaded: Record<string, Session> = raw && typeof raw === 'object' ? (raw as Record<string, Session>) : {};
  store = loaded;

  const before = Object.keys(loaded).length;
  purgeExpired(loaded);
  const after = Object.keys(loaded).length;
  if (before !== after) {
    log.info(`[Sessions] ${before - after} expired session(s) dropped at load time.`);
  }

  return loaded;
}

function save() {
  if (!store) return;
  try {
    writeJsonAtomic(SESSIONS_FILE, store);
  } catch (err) {
    log.error(`[Sessions] Enregistrement impossible : ${(err as Error).message}`);
  }
}

/** Programme une écriture, en repoussant celle déjà prévue. */
function saveSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    save();
  }, SAVE_DEBOUNCE_MS);
  // Une écriture en attente ne doit pas retenir le process au moment de sortir.
  if (typeof saveTimer.unref === 'function') saveTimer.unref();
}

function purgeExpired(store: Record<string, Session>): boolean {
  const now = Date.now();
  let touched = false;
  for (const [id, session] of Object.entries(store)) {
    if (!session || typeof session !== 'object' || now - (session.lastSeenAt || 0) > MAX_AGE_MS) {
      delete store[id];
      touched = true;
    }
  }
  return touched;
}

/**
 * Empreinte sous laquelle une session est rangée sur le disque.
 *
 * L'identifiant de session est l'équivalent d'un mot de passe : le présenter
 * suffit à être cette personne. Il était écrit tel quel dans
 * `data/sessions.json`, si bien qu'une lecture de ce fichier — une sauvegarde,
 * un dossier synchronisé, une copie du projet sur une seconde machine —
 * rendait chaque session rejouable telle quelle.
 *
 * Le navigateur garde la valeur en clair, dans son cookie ; le disque n'en
 * garde que l'empreinte. Le serveur hache ce qu'on lui présente et compare.
 *
 * SHA-256 nu, sans sel ni étirement, et c'est suffisant ici : ce qu'on hache
 * n'est pas un secret choisi par un humain mais 32 octets tirés au hasard.
 * Rien à deviner, donc rien qu'un dictionnaire puisse accélérer.
 *
 * @param sessionId
 */
function fingerprint(sessionId: string): string {
  return crypto.createHash('sha256').update(String(sessionId)).digest('hex');
}

/**
 * Ouvre une session pour un compte Discord.
 *
 * Un compte en tient plusieurs à la fois, et il le faut : la même personne
 * ouvre le tableau de bord sur son ordinateur, sur celui du bureau, sur son
 * téléphone. N'en garder qu'une les faisait s'expulser mutuellement — se
 * connecter ici fermait la session de là-bas, dont le rechargement suivant
 * renvoyait à la porte, ce qui fermait celle d'ici à son tour. Une boucle sans
 * fin, et l'impression que la connexion ne tient jamais.
 *
 * Deux craintes avaient motivé la session unique, et une seule tenait :
 *
 *  - « révoquer un invité en oublierait » — non : `revokeUser` parcourt tout le
 *    magasin et ferme chaque session du compte, quel qu'en soit le nombre.
 *  - « chaque passage en laisserait une de plus » — celle-là est réelle, d'où un
 *    plafond : au-delà, les plus anciennes s'effacent d'elles-mêmes.
 *
 * @param user
 *   Réponse de `GET /users/@me`, telle que Discord la rend.
 */
function create(user: { id: string; username: string; global_name?: string; avatar?: string }): {
  id: string;
  session: Session;
} {
  const store = load();
  keepRecent(String(user.id), MAX_PER_USER - 1);

  const id = crypto.randomBytes(32).toString('hex');
  // Rangée sous son empreinte : c'est elle qui touche le disque, jamais `id`.
  const key = fingerprint(id);
  const now = Date.now();

  store[key] = {
    userId: String(user.id),
    username: user.username || '',
    displayName: user.global_name || user.username || '',
    avatar: user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64` : null,
    createdAt: now,
    lastSeenAt: now,
  };

  save();
  log.info(`[Sessions] Session opened for ${store[key].displayName} (${user.id}).`);
  // `id` part dans le cookie, `store[key]` reste ici : les deux ne se
  // rencontrent plus que le temps d'un hachage.
  return { id, session: store[key] };
}

/**
 * Retrouve une session valable.
 * @param sessionId
 * @returns La session, ou null si inconnue ou expirée.
 */
function get(sessionId: string | null | undefined): Session | null {
  if (!sessionId) return null;
  const store = load();

  const key = fingerprint(sessionId);
  const session = store[key];
  if (!session) return null;

  if (Date.now() - (session.lastSeenAt || 0) > MAX_AGE_MS) {
    delete store[key];
    save();
    return null;
  }

  return session;
}

/**
 * Ferme une session, et une seule.
 *
 * Distincte de `revokeUser`, qui ferme les sessions d'un compte désigné :
 * celle-ci ferme celle que porte ce navigateur, sans avoir à savoir de qui elle
 * est. C'est le geste de son propre porteur — quitter son compte — et il ne doit
 * rien devoir à une identité qu'on vient précisément d'abandonner.
 *
 * @param sessionId
 * @returns La session existait-elle.
 */
function destroy(sessionId: string): boolean {
  const store = load();
  if (!sessionId) return false;
  const key = fingerprint(sessionId);
  if (!store[key]) return false;
  delete store[key];
  save();
  return true;
}

/**
 * Nombre de sessions simultanées par compte.
 *
 * Assez pour les appareils d'une personne — deux ordinateurs, un téléphone, un
 * second navigateur — et assez peu pour qu'une suite de connexions ne laisse pas
 * une traînée indéfinie derrière elle.
 */
const MAX_PER_USER = 8;

/**
 * Ne garde que les `limit` sessions les plus récentes d'un compte.
 *
 * Les plus anciennes partent en premier : c'est celle qu'on vient d'utiliser
 * qu'il faut préserver, jamais celle qu'on a oubliée sur une machine prêtée.
 *
 * @param userId
 * @param limit
 */
function keepRecent(userId: string, limit: number): void {
  const store = load();
  const owned = Object.entries(store)
    .filter(([, session]) => session && session.userId === userId)
    .sort((a, b) => (b[1].lastSeenAt || 0) - (a[1].lastSeenAt || 0));

  for (const [id] of owned.slice(Math.max(0, limit))) delete store[id];
}

/** Repousse l'expiration d'une session encore active. */
function touch(sessionId: string | null | undefined): Session | null {
  const session = get(sessionId);
  if (!session) return null;
  session.lastSeenAt = Date.now();
  saveSoon();
  return session;
}

/**
 * Ferme toutes les sessions d'un compte.
 *
 * C'est ce que fait la révocation d'un invité : les droits disparaissent de la
 * base, et l'onglet resté ouvert perd son identité au message suivant.
 *
 * @param userId
 * @returns Nombre de sessions fermées.
 */
function revokeUser(userId: string): number {
  const store = load();
  let count = 0;
  for (const [id, session] of Object.entries(store)) {
    if (session && session.userId === String(userId)) {
      delete store[id];
      count++;
    }
  }
  if (count) {
    save();
    log.info(`[Sessions] ${count} session(s) closed for user ${userId}.`);
  }
  return count;
}

/**
 * Comptes reconnus au moins une fois, du plus récemment vu au plus ancien.
 *
 * Sert au tableau de bord du maître : un invité déjà authentifié n'a plus
 * besoin du lien, et doit apparaître même s'il a quitté le salon vocal.
 */
function listUsers(): Array<{ userId: string; displayName: string; avatar: string | null; lastSeenAt: number }> {
  const store = load();

  /*
   * Un compte par ligne, et non une session par ligne.
   *
   * Depuis qu'une personne peut ouvrir le tableau de bord sur plusieurs
   * appareils, compter les sessions la ferait apparaître deux fois dans la
   * fenêtre de partage — deux lignes de droits pour un seul invité, dont on ne
   * saurait laquelle fait foi.
   */
  const byUser = new Map<string, { userId: string; displayName: string; avatar: string | null; lastSeenAt: number }>();
  for (const session of Object.values(store)) {
    if (!session) continue;
    const seen = session.lastSeenAt || 0;
    const known = byUser.get(session.userId);
    if (known && known.lastSeenAt >= seen) continue;
    byUser.set(session.userId, {
      userId: session.userId,
      displayName: session.displayName,
      avatar: session.avatar || null,
      lastSeenAt: seen,
    });
  }

  return [...byUser.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

/** Écrit sans attendre le délai — à l'extinction du process. */
function flush() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  save();
}

export { COOKIE_NAME, SESSIONS_FILE, MAX_AGE_MS, create, get, touch, destroy, revokeUser, listUsers, flush };
