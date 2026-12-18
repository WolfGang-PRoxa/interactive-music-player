/**
 * Registre des bus de mixage, un par serveur.
 *
 * Le moteur est associé à la file par une `WeakMap`, comme l'est déjà la
 * session de lecture : une file détruite emporte son bus, sans qu'aucun ménage
 * explicite ne soit à faire.
 *
 * Le point d'entrée est `ensureEngine()` : le pont posé sur le lecteur
 * l'appelle au moment de jouer, et c'est là que le bus se monte, une fois la
 * connexion vocale établie. Partout ailleurs, `activeEngine()` suffit — il rend
 * `null` quand la diffusion ne passe pas par le bus, et l'appelant retombe
 * alors sur le chemin d'origine de discord-player.
 */

import MixEngine from './MixEngine';
import database from '../../database/Database';
import log from '../../utils/logger';
import type { GuildQueue } from 'discord-player';

/** @type {WeakMap<object, MixEngine>} file → moteur */
const engines: WeakMap<object, MixEngine> = new WeakMap();

/**
 * La diffusion de ce serveur passe-t-elle par le bus ?
 *
 * En diffusion personnelle, le son sort du navigateur : le bot ne joue rien
 * dans le salon, et monter un bus n'aurait pas d'objet.
 */
function expectedBus(queue: GuildQueue): boolean {
  const guildId = queue?.guild?.id;
  if (!guildId) return false;
  try {
    return database.getSettings(guildId).broadcastMode !== 'personal';
  } catch (e) {
    return false;
  }
}

/**
 * Moteur en place pour cette file, s'il diffuse effectivement.
 *
 * Seule l'existence du bus fait foi, pas le mode de diffusion enregistré : au
 * moment de basculer en diffusion personnelle, le réglage change avant que
 * l'état de lecture ne soit relevé, et consulter le réglage ici ferait répondre
 * l'ancien chemin — avec une position de lecture qui n'a plus de sens. C'est
 * `removeEngine()` qui met fin au bus, explicitement.
 */
function activeEngine(queue: GuildQueue): MixEngine | null {
  if (!queue) return null;
  const engine = engines.get(queue);
  return engine && engine.active ? engine : null;
}

/**
 * Monte le bus si les conditions sont réunies, et le rend.
 *
 * @returns null si la diffusion ne doit pas passer par le bus
 *   — l'appelant reprend alors le chemin d'origine.
 */
function ensureEngine(queue: GuildQueue): MixEngine | null {
  if (!queue || !expectedBus(queue)) return null;
  if (!queue.dispatcher?.voiceConnection) return null;

  const existing = engines.get(queue);
  if (existing && existing.active) {
    existing.checkSubscription();
    return existing;
  }

  const engine = new MixEngine(queue);
  try {
    if (!engine.start()) return null;
  } catch (err) {
    log.error('[MixEngine] The mix bus could not be mounted:', (err as Error).message);
    return null;
  }

  engines.set(queue, engine);
  return engine;
}

/**
 * Referme le bus d'une file, s'il y en a un.
 */
function removeEngine(queue: GuildQueue) {
  const engine = queue && engines.get(queue);
  if (!engine) return;
  engine.stop();
  engines.delete(queue);
}

export { ensureEngine, activeEngine, removeEngine, expectedBus };
