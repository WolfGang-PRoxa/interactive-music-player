/**
 * Les commandes slash : un module par fichier de ce dossier.
 *
 * La liste est écrite en toutes lettres plutôt que lue sur le disque
 * (`readdirSync`) : l'application de bureau livre le bot regroupé en un seul
 * fichier (desktop/scripts/stage-bot.js), et le regroupeur ne suit que les
 * `require` dont il voit le chemin. tests/commandList.js vérifie qu'aucun
 * fichier du dossier n'y manque.
 *
 * `queue` exporte plusieurs commandes ; les autres, une seule (`data`,
 * `execute`). Chaque module n'est chargé qu'à la demande.
 */

import type { Command } from '../types/command';

const commandModules = {
  broadcast: (): Command => (require('./broadcast') as typeof import('./broadcast')).default,
  ducking: (): Command => (require('./ducking') as typeof import('./ducking')).default,
  nowplaying: (): Command => (require('./nowplaying') as typeof import('./nowplaying')).default,
  play: (): Command => (require('./play') as typeof import('./play')).default,
  playlist: (): Command => (require('./playlist') as typeof import('./playlist')).default,
  queue: (): typeof import('./queue') => require('./queue') as typeof import('./queue'),
  volume: (): Command => (require('./volume') as typeof import('./volume')).default,
};

export default commandModules;
