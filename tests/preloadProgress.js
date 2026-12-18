/**
 * Vérifie le message léger des téléchargements en cours.
 *
 * Jusqu'en 0.3.0, chaque palier d'un téléchargement renvoyait à chaque onglet
 * l'état complet du tableau de bord, playlists comprises : 1,5 Mo pour 3 000
 * pistes, jusqu'à 6 à 7 fois par seconde (tests/perf/state.js). Ce que ce test
 * tient :
 *
 *  - **Le bot** (`PreloadManager.progressSnapshot`, `WebServer._onPreloadProgress`)
 *    envoie un état complet quand un téléchargement commence, finit ou échoue,
 *    et le seul message `preloadProgress` quand des pourcentages ont bougé.
 *  - **Le tableau de bord** (js/preloadProgress.js) reporte ces pourcentages
 *    sur toutes les copies de la piste dans son dernier état, sans toucher à
 *    une piste déjà préchargée, et fait avancer la barre d'une requalification.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

// Le bot range ses données sous le dossier courant : un dossier à soi, avant tout require.
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-preload-progress-'));
fs.mkdirSync(path.join(work, 'data'));
process.chdir(work);

const SRC = path.join(__dirname, '..', 'src');

const playerPath = require.resolve('discord-player', { paths: [SRC] });
const realPlayer = require(playerPath);
require.cache[playerPath].exports = {
  ...realPlayer,
  useMainPlayer: () => ({ queues: { get: () => null, cache: new Map() } }),
};

const log = require(path.join(SRC, 'utils', 'logger')).default;
for (const level of ['info', 'debug', 'warn', 'success']) if (typeof log[level] === 'function') log[level] = () => {};

const preloadManager = require(path.join(SRC, 'audio', 'PreloadManager')).default;
const database = require(path.join(SRC, 'database', 'Database')).default;
const webServer = require(path.join(SRC, 'web', 'WebServer')).default;

let failed = 0;
let passed = 0;
const check = (label, ok, detail = '') => {
  if (ok) {
    passed++;
    console.log(`  ok    ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
};

const URL_A = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
const URL_B = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';

console.log('\n=== Côté bot ===\n');

database.globalData.playlists = [
  {
    id: 'p1',
    name: 'Grande playlist',
    tracks: Array.from({ length: 500 }, (_, i) => ({
      title: `Titre ${i}`,
      url: i === 0 ? URL_A : `https://www.youtube.com/watch?v=${String(i).padStart(11, 'x')}`,
      duration: '3:00',
      queryType: 'youtubeVideo',
    })),
  },
];

/** Un onglet : il garde ce qu'on lui envoie. */
const tab = { readyState: 1, selectedGuildId: 'g1', selectedVoiceChannelId: null, sent: [] };
tab.send = (text) => tab.sent.push(JSON.parse(text));
webServer.wss = { clients: new Set([tab]) };
const lastTypes = () => tab.sent.map((m) => m.type);

preloadManager.activeDownloads.clear();
preloadManager.cacheIndex.clear();
webServer._onPreloadProgress();
tab.sent.length = 0;

preloadManager.activeDownloads.set('ka@320', { url: URL_A, progress: 5, cancel() {} });
webServer._onPreloadProgress();
check('un téléchargement qui commence envoie l’état complet', lastTypes().at(-1) === 'state');
const fullBytes = Buffer.byteLength(JSON.stringify(tab.sent.at(-1)));

tab.sent.length = 0;
preloadManager.activeDownloads.get('ka@320').progress = 40;
webServer._onPreloadProgress();
check(
  'un pourcentage qui avance envoie le message léger',
  lastTypes().join() === 'preloadProgress',
  lastTypes().join(),
);
const light = tab.sent[0];
check(
  '… avec l’adresse et le pourcentage de la piste',
  light.data.downloads.length === 1 && light.data.downloads[0].url === URL_A && light.data.downloads[0].progress === 40,
);
const lightBytes = Buffer.byteLength(JSON.stringify(light));
check('… bien plus petit que l’état complet', lightBytes * 100 < fullBytes, `${lightBytes} o contre ${fullBytes} o`);

tab.sent.length = 0;
preloadManager.activeDownloads.set('kb@320', { url: URL_B, progress: 5, requalifyFrom: '128', cancel() {} });
webServer._onPreloadProgress();
check('un second téléchargement envoie l’état complet', lastTypes().join() === 'state');

tab.sent.length = 0;
preloadManager.activeDownloads.delete('ka@320');
preloadManager.cacheIndex.set('ka', { file: 'ka.320.mp3', bitrate: '320', size: 1, mtime: 1 });
webServer._onPreloadProgress();
check('un téléchargement fini envoie l’état complet', lastTypes().join() === 'state');

tab.sent.length = 0;
preloadManager.activeDownloads.get('kb@320').progress = 60;
webServer._onPreloadProgress();
check(
  'une requalification qui avance est marquée comme telle',
  lastTypes().join() === 'preloadProgress' && tab.sent[0].data.downloads[0].requalify === true,
);

tab.sent.length = 0;
preloadManager.activeDownloads.clear();
webServer._onPreloadProgress();
tab.sent.length = 0;
webServer._onPreloadProgress();
check('sans téléchargement ni changement, rien n’est envoyé', tab.sent.length === 0);

const idle = {
  readyState: 1,
  selectedGuildId: null,
  sent: [],
  send(t) {
    this.sent.push(t);
  },
};
webServer.wss.clients.add(idle);
preloadManager.activeDownloads.set('kc@320', { url: URL_A, progress: 5, cancel() {} });
webServer._onPreloadProgress();
preloadManager.activeDownloads.get('kc@320').progress = 50;
webServer._onPreloadProgress();
check('un onglet qui n’a pas choisi de serveur ne reçoit rien', idle.sent.length === 0);
preloadManager.activeDownloads.clear();

console.log('\n=== Côté tableau de bord ===\n');

const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(SRC, 'web', 'public', 'js', 'preloadProgress.js'), 'utf8'), context);
const apply = context.window.MusicPlayer.applyPreloadProgress;

const fresh = () => ({
  currentTrack: { url: URL_A, isPreloaded: false, isPreloading: true, preloadProgress: 10 },
  queue: [{ url: URL_A, isPreloaded: false, isPreloading: false, preloadProgress: 0 }, { url: 'autre' }],
  history: [
    { url: URL_B, isPreloaded: true, preloadProgress: 100, requalify: { progress: 5, from: '128', to: '320' } },
  ],
  playlists: [{ tracks: [{ url: URL_A, isPreloaded: false, preloadProgress: 0 }] }],
});

let state = fresh();
let changed = apply(state, [{ url: URL_A, progress: 55, requalify: false }]);
check('chaque copie de la piste avance', changed === 3, `${changed} modifiée(s)`);
check(
  '… piste en cours, file et playlists',
  state.currentTrack.preloadProgress === 55 &&
    state.queue[0].preloadProgress === 55 &&
    state.queue[0].isPreloading === true &&
    state.playlists[0].tracks[0].preloadProgress === 55,
);
check('… et pas les autres pistes', state.queue[1].preloadProgress === undefined);
check(
  'un second message identique ne change rien',
  apply(state, [{ url: URL_A, progress: 55, requalify: false }]) === 0,
);

state = fresh();
changed = apply(state, [{ url: URL_B, progress: 70, requalify: true }]);
check(
  'une requalification fait avancer sa propre barre',
  changed === 1 && state.history[0].requalify.progress === 70 && state.history[0].isPreloaded === true,
);
state = fresh();
apply(state, [{ url: URL_B, progress: 70, requalify: false }]);
check('une piste déjà préchargée garde son état', state.history[0].preloadProgress === 100);
check('sans état, rien ne se passe', apply(null, [{ url: URL_A, progress: 1 }]) === 0);
check('un message vide ne change rien', apply(fresh(), []) === 0);

check(
  'le module est chargé par la page',
  fs.readFileSync(path.join(SRC, 'web', 'public', 'index.html'), 'utf8').includes('js/preloadProgress.js'),
);
check(
  'et app.js lui passe le message',
  /type === 'preloadProgress'[\s\S]{0,400}applyPreloadProgress\(state/.test(
    fs.readFileSync(path.join(SRC, 'web', 'public', 'app.js'), 'utf8'),
  ),
);

try {
  database.flush?.();
} catch (e) {}
process.chdir(os.tmpdir());
fs.rmSync(work, { recursive: true, force: true });

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed === 0 ? 0 : 1);
