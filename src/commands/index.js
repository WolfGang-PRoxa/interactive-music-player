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
 * `execute`).
 */
module.exports = {
  broadcast: () => require('./broadcast'),
  ducking: () => require('./ducking'),
  nowplaying: () => require('./nowplaying'),
  play: () => require('./play'),
  playlist: () => require('./playlist'),
  queue: () => require('./queue'),
  volume: () => require('./volume'),
};
