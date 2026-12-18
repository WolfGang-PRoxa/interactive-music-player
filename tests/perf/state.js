/**
 * Ce que coûte au bot un état du tableau de bord, selon le volume des playlists.
 *
 * Chaque message `state` porte toutes les playlists, piste par piste. Il est
 * construit (`getState`) puis sérialisé deux fois par onglet ouvert : une fois
 * pour savoir s'il a changé, une fois pour l'envoyer. Pendant un téléchargement,
 * la progression le renvoie jusqu'à 6 à 7 fois par seconde et par onglet, sans
 * cette comparaison. Tout se fait sur le fil du bot, celui qui sert aussi les
 * trames audio toutes les 20 ms.
 *
 * Les playlists sont synthétiques (pistes YouTube, une qualité figée chacune) :
 * le test ne dépend ni de Discord ni du réseau.
 *
 * Usage : node tests/perf/state.js [--runs 20]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, summarize, timeRuns, Report, parseArgs } = require('./lib');
const budgets = require('./budgets');

// Le bot range ses données sous le dossier courant : un dossier à soi, avant tout require.
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-perf-state-'));
fs.mkdirSync(path.join(work, 'data'));
process.chdir(work);

const SRC = path.join(ROOT, 'src');

// Un lecteur sans file : l'état ne contient alors que les playlists et les réglages.
const playerPath = require.resolve('discord-player', { paths: [SRC] });
const realPlayer = require(playerPath);
const fakePlayer = { queues: { get: () => null, cache: new Map() } };
require.cache[playerPath].exports = { ...realPlayer, useMainPlayer: () => fakePlayer };

const quietLog = require(path.join(SRC, 'utils', 'logger')).default;
for (const level of ['info', 'debug', 'warn', 'success'])
  if (typeof quietLog[level] === 'function') quietLog[level] = () => {};

const database = require(path.join(SRC, 'database', 'Database')).default;
const webServer = require(path.join(SRC, 'web', 'WebServer')).default;

function fillPlaylists(playlists, tracksEach) {
  database.globalData.playlists = Array.from({ length: playlists }, (_, p) => ({
    id: `perf-${p}`,
    name: `Playlist ${p}`,
    tracks: Array.from({ length: tracksEach }, (_, i) => ({
      title: `Titre ${p}-${i}`,
      author: 'Artiste',
      duration: '3:45',
      thumbnail: `https://i.ytimg.com/vi/${String(i).padStart(11, 'x')}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${(p * 100000 + i).toString(36).padStart(11, 'x')}`,
      queryType: 'youtubeVideo',
    })),
  }));
}

async function main() {
  const args = parseArgs();
  const runs = Number(args.runs) || 20;
  const report = new Report('État du tableau de bord');

  for (const [playlists, each] of [
    [5, 100],
    [10, 300],
    [20, 500],
  ]) {
    const total = playlists * each;
    fillPlaylists(playlists, each);
    let state = webServer.getState('perf-guild');
    const build = summarize(timeRuns(() => (state = webServer.getState('perf-guild')), { runs }));
    let message = '';
    const serialize = summarize(
      timeRuns(
        () => {
          const { botStats, ...withoutStats } = state;
          JSON.stringify(withoutStats);
          message = JSON.stringify({ type: 'state', data: state });
        },
        { runs },
      ),
    );
    const perTab = build.median + serialize.median;
    const kb = Buffer.byteLength(message) / 1024;
    report.add(`${total} pistes : état complet, par onglet`, perTab, {
      digits: 1,
      budget: total === 3000 ? budgets.state.fullStateMs3000 : null,
      detail: `construction ${build.median.toFixed(1)} ms + 2 sérialisations ${serialize.median.toFixed(1)} ms, ${Math.round(kb)} Ko`,
    });
    if (total === 3000) {
      // Ce que reçoit un onglet à chaque palier de téléchargement.
      const progressKb = progressMessageKb(state);
      report.add('3000 pistes : message de progression d’un téléchargement', progressKb, {
        unit: 'Ko',
        digits: 2,
        budget: budgets.state.progressMessageKb3000,
        detail: 'jusqu’à 6 à 7 par seconde et par onglet',
      });
      const light = typeof webServer.progressMessage === 'function';
      report.add(
        '3000 pistes : temps du bot pris par la progression, 1 onglet',
        light ? 0 : (perTab * 1000) / 150 / 10,
        {
          unit: '% d’un cœur',
          digits: 1,
          detail: light ? 'message léger : quelques microsecondes par palier' : 'un état complet toutes les 150 ms',
        },
      );
    }
  }

  report.print();
  try {
    database.flush?.();
  } catch (e) {}
  fs.rmSync(work, { recursive: true, force: true });
  return report;
}

/**
 * Taille du message que reçoit un onglet quand un téléchargement avance.
 *
 * Jusqu'en 0.3.0, `preloadManager.onProgress` (WebServer.start) envoyait un
 * état complet. Depuis, il envoie `progressMessage()` tant que seuls des
 * pourcentages ont bougé : c'est lui qui est mesuré quand il existe.
 */
function progressMessageKb(state) {
  if (typeof webServer.progressMessage === 'function') {
    // Trois téléchargements en cours, le réglage par défaut du préchargement.
    const downloads = state.playlists[0].tracks
      .slice(0, 3)
      .map((t) => ({ url: t.url, progress: 42, requalify: false }));
    return Buffer.byteLength(JSON.stringify(webServer.progressMessage({ downloads }))) / 1024;
  }
  return Buffer.byteLength(JSON.stringify({ type: 'state', data: state })) / 1024;
}

if (require.main === module) {
  main().then((r) => process.exit(r.over ? 1 : 0));
}

module.exports = { main };
