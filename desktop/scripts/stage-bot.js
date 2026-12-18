/**
 * Prépare le bot que l'application livre : son code suivi par Git et ses
 * dépendances de production, dans desktop/.bot, qu'electron-builder copie
 * tel quel dans resources/bot (voir electron-builder.yml).
 *
 *   node desktop/scripts/stage-bot.js
 *
 * Doit tourner sur la plateforme visée : les dépendances du bot comportent des
 * binaires propres à chacune — FFmpeg, yt-dlp, le chiffrement DAVE — que npm
 * télécharge pour la machine qui l'exécute. D'où une construction par système
 * (.github/workflows/desktop.yml).
 *
 * Le bot tourne avec le Node d'Electron : ses modules natifs sont en Node-API
 * (chiffrement DAVE, mediaplex), donc indépendants de la version de Node.
 * `better-sqlite3`, dépendance facultative que `src/` n'utilise pas, ne l'est
 * pas : il est retiré.
 *
 * yt-dlp ne vient pas du `postinstall` de youtube-dl-exec mais du lien direct
 * de sa dernière release : voir stageYtDlp.
 *
 * Enfin, le bot, écrit en TypeScript, est compilé et regroupé en un seul
 * fichier, `src/index.js` (bundle-bot.js) : à froid, sous Windows, c'est la
 * lecture de milliers de fichiers qui faisait la lenteur du démarrage.
 */

'use strict';

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');

const { bundleBot } = require('./bundle-bot');

const REPO = path.resolve(__dirname, '..', '..');
const OUTPUT = path.join(REPO, 'desktop', '.bot');

/**
 * Dépendances installées mais inutiles au bot livré, chemins sous
 * node_modules. Le bot livré est déjà compilé et regroupé : tsx (et l'esbuild
 * qu'il emporte) n'exécute le source TypeScript que dans un clone, et le
 * compilateur TypeScript (24 Mo), que réclame la copie de discord-voip écartée
 * par tools/keep-voice-receiver.js, n'est chargé par rien.
 */
const UNUSED = ['better-sqlite3', 'tsx', 'esbuild', '@esbuild', 'typescript', 'discord-player/node_modules/typescript'];

/**
 * Ce que le bot n'emporte pas : les tests, l'application elle-même, les
 * lanceurs qu'elle remplace, et le service de compte (`cloudflare/`, déployé à part). `tools/keep-voice-receiver.js` reste : c'est le
 * `postinstall` du bot, que `npm ci` rejoue ici.
 */
function shipped(file) {
  if (file === 'tools/keep-voice-receiver.js') return true;
  const excludedDirs = ['tests/', 'desktop/', '.github/', 'tools/', 'branding/', 'cloudflare/'];
  if (excludedDirs.some((dir) => file.startsWith(dir))) return false;
  // tsconfig.json non plus : esbuild l'appliquerait aussi aux dépendances
  // regroupées (« use strict » ajouté partout). Sans lui, il compile le bot
  // comme tsx (cible ES2023 et plus : champs de classe standard).
  const excludedFiles = ['Start bot.vbs', 'Create shortcut.vbs', 'TODO.md', '.gitignore', 'tsconfig.json'];
  return !excludedFiles.includes(file);
}

function log(message) {
  console.log(`[stage] ${message}`);
}

function get(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'imp-desktop-build' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return resolve(get(new URL(res.headers.location, url).toString()));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`${url} → HTTP ${res.statusCode}`));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

/** Copie le code du bot suivi par Git, puis installe ses dépendances. */
function stageBot() {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: REPO })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .filter(shipped);
  for (const file of files) {
    const target = path.join(OUTPUT, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(REPO, file), target);
  }
  log(`${files.length} files of the bot copied`);

  log('npm ci --omit=dev');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npm, ['ci', '--omit=dev', '--no-audit', '--no-fund'], {
    cwd: OUTPUT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    // yt-dlp est rapporté à part, voir stageYtDlp.
    env: { ...process.env, YOUTUBE_DL_SKIP_DOWNLOAD: 'true' },
  });
  for (const name of UNUSED) {
    fs.rmSync(path.join(OUTPUT, 'node_modules', name), { recursive: true, force: true });
  }
}

/**
 * Rapporte yt-dlp à la place du `postinstall` de youtube-dl-exec.
 *
 * Celui-ci interroge l'API GitHub sans s'authentifier — il prévoit bien un
 * jeton, mais le passe à `fetch` hors de ses en-têtes —, et les runners
 * partagent leurs adresses : le quota de 60 requêtes par heure y est souvent
 * déjà épuisé, et la construction échouait au hasard (« API rate limit
 * exceeded »). Le lien de téléchargement direct de la dernière release ne
 * passe pas par l'API, donc par aucun quota. L'empreinte publiée avec la
 * release est vérifiée, comme pour Node.
 *
 * Sous Linux, le fichier nommé `yt-dlp` de la release est une archive Python
 * qui exige Python 3 sur la machine : on prend l'exécutable autonome
 * `yt-dlp_linux`, déposé sous le nom que youtube-dl-exec appelle.
 */
const YT_DLP_ASSETS = {
  win32: { asset: 'yt-dlp.exe', name: 'yt-dlp.exe' },
  linux: { asset: 'yt-dlp_linux', name: 'yt-dlp' },
  darwin: { asset: 'yt-dlp_macos', name: 'yt-dlp' },
};

async function stageYtDlp(bot) {
  const { asset: file, name } = YT_DLP_ASSETS[process.platform] || { asset: 'yt-dlp', name: 'yt-dlp' };
  const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      log(`yt-dlp (${file})`);
      const [binary, sums] = await Promise.all([get(`${base}/${file}`), get(`${base}/SHA2-256SUMS`)]);
      const expected = sums
        .toString('utf8')
        .split('\n')
        .map((line) => line.trim().split(/\s+/))
        .find(([, f]) => f === file)?.[0];
      const actual = crypto.createHash('sha256').update(binary).digest('hex');
      if (!expected || expected !== actual) throw new Error(`checksum mismatch for ${file}`);

      const dir = path.join(bot, 'node_modules', 'youtube-dl-exec', 'bin');
      fs.mkdirSync(dir, { recursive: true });
      const target = path.join(dir, name);
      fs.writeFileSync(target, binary);
      if (process.platform !== 'win32') fs.chmodSync(target, 0o755);
      log(`yt-dlp: ${(binary.length / 1048576).toFixed(1)} MB`);
      return;
    } catch (err) {
      lastError = err;
      log(`yt-dlp, attempt ${attempt} failed: ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
    }
  }
  throw lastError;
}

function countFiles(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    count += entry.isDirectory() ? countFiles(path.join(dir, entry.name)) : 1;
  }
  return count;
}

async function main() {
  fs.rmSync(OUTPUT, { recursive: true, force: true });
  fs.mkdirSync(OUTPUT, { recursive: true });
  stageBot();
  await stageYtDlp(OUTPUT);
  // Un seul fichier JavaScript à lire au démarrage : voir bundle-bot.js.
  const { bytes, inputs } = await bundleBot(OUTPUT);
  log(`bundle: ${inputs} modules in src/index.js (${(bytes / 1048576).toFixed(1)} MB)`);
  log(`${countFiles(OUTPUT)} files in ${path.relative(REPO, OUTPUT)}`);
}

main().catch((err) => {
  console.error(`[stage] ${err.stack || err.message}`);
  process.exit(1);
});
