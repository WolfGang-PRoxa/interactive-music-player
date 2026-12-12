/**
 * Sonde du démarrage du bot, préchargée avec `node -r` par tests/perf/startup.js.
 *
 * Elle ne touche pas au code du bot : elle observe ses lignes de journal et
 * note l'instant de chaque étape, compte les modules chargés, et relève le plus
 * long blocage de la boucle d'événements. Le résultat sort en une ligne
 * `PERF-STARTUP {...}` sur stderr, puis le processus s'arrête.
 *
 * Le bot ne se connecte jamais à Discord : `Client.prototype.login` est
 * remplacé par une promesse qui ne se résout pas. On mesure donc ce qui dépend
 * de la machine (chargement des modules, préparation du lecteur, session
 * YouTube), pas l'aller-retour avec Discord, qui ne dépend pas du code.
 * Dans une version regroupée en un seul fichier, discord.js ne passe plus par
 * `Module._load` : l'échec de la connexion (jeton factice) est alors toléré,
 * `process.exit` étant neutralisé jusqu'à la fin de la mesure.
 *
 * Avec `PERF_KEEP_ALIVE=1`, le bot reste en marche après la mesure : c'est ainsi
 * que tests/perf/dashboard.js obtient un tableau de bord à charger.
 */
const { performance } = require('perf_hooks');
const Module = require('module');

const originalLoad = Module._load;
Module._load = function patchedLoad(request) {
  const exported = originalLoad.apply(this, arguments);
  if (request === 'discord.js' && exported && exported.Client && !exported.Client.__perfProbe) {
    exported.Client.__perfProbe = true;
    exported.Client.prototype.login = () => new Promise(() => {});
  }
  return exported;
};

const realExit = process.exit;
let finished = false;
process.exit = (code) => {
  if (finished) realExit.call(process, code);
};

const marks = {};
const counts = {};
let worstBlock = 0;
let blockDuringStart = 0;
let last = performance.now();
const loop = setInterval(() => {
  const now = performance.now();
  worstBlock = Math.max(worstBlock, now - last - 10);
  last = now;
}, 10);

const loadedPackages = () => {
  const files = Object.keys(require.cache);
  // Un module remplacé par un chargement différé (src/utils/youtubeiStartup.js)
  // est dans le cache sous la forme d'un Proxy : il n'a pas été lu.
  const loaded = (name) =>
    files.some(
      (f) =>
        f.includes(`node_modules${require('path').sep}${name}${require('path').sep}`) &&
        !require('util').types.isProxy(require.cache[f].exports),
    );
  return { cjsModules: files.length, jsdomLoaded: loaded('jsdom') };
};

const writeErr = process.stderr.write.bind(process.stderr);
const writeOut = process.stdout.write.bind(process.stdout);

function finish() {
  finished = true;
  clearInterval(loop);
  const result = { ...Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, Math.round(v)])), ...counts };
  result.maxEventLoopBlockMs = Math.round(Math.max(0, worstBlock));
  result.eventLoopBlockBeforeListenMs = Math.round(Math.max(0, blockDuringStart));
  writeErr(`PERF-STARTUP ${JSON.stringify(result)}\n`);
  if (process.env.PERF_KEEP_ALIVE === '1') return;
  realExit.call(process, 0);
}

function observe(chunk) {
  const text = String(chunk);
  const now = performance.now();
  if (marks.listen === undefined && /\[WebServer\] Listening/.test(text)) {
    marks.listen = now;
    // Avant l'écoute, personne n'attend le bot : seul compte ensuite ce qui
    // empêche le tableau de bord, déjà affiché, de répondre.
    blockDuringStart = Math.max(worstBlock, now - last - 10);
    worstBlock = 0;
    last = now;
    const at = loadedPackages();
    counts.modulesAtListen = at.cjsModules;
  }
  if (marks.commands === undefined && /commands loaded/.test(text)) marks.commands = now;
  if (marks.player === undefined && /discord-player initialised/.test(text)) {
    marks.player = now;
    const at = loadedPackages();
    counts.modulesAtPlayer = at.cjsModules;
    counts.jsdomLoaded = at.jsdomLoaded;
    // Laisse passer ce qui suit l'initialisation dans le même tour (présence…).
    setTimeout(finish, 50);
  }
}

process.stdout.write = (chunk, ...rest) => {
  observe(chunk);
  return writeOut(chunk, ...rest);
};
process.stderr.write = (chunk, ...rest) => {
  observe(chunk);
  return writeErr(chunk, ...rest);
};

setTimeout(() => {
  if (finished) return;
  writeErr(`PERF-STARTUP ${JSON.stringify({ timeout: true, ...marks })}\n`);
  finished = true;
  realExit.call(process, 2);
}, 120000).unref();
