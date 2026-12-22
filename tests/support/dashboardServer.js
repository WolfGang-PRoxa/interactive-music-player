/**
 * Le vrai tableau de bord, servi par le vrai bot, sans connexion à Discord.
 *
 * Le bot tourne dans un dossier de travail jetable, avec la sonde de
 * tests/perf/startupProbe.js, qui remplace la connexion. La page est celle
 * d'avant « Ready! » : mêmes fichiers, mêmes boîtes, mêmes réglages.
 */
const cp = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { ROOT, scratchDir, botScript } = require('../perf/lib');

const PROBE = path.join(__dirname, '..', 'perf', 'startupProbe.js');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Lance un bot jetable ; renvoie l'adresse de son tableau de bord, jeton compris. */
async function startBot(bot = ROOT) {
  const work = scratchDir('imp-dash-');
  const port = await freePort();
  const env = { ...process.env, DISCORD_TOKEN: 'perf.invalid.token', PORT: String(port), HOST: '127.0.0.1' };
  Object.assign(env, { IMP_LOG_DIR: path.join(work, 'logs'), PERF_KEEP_ALIVE: '1', AUTO_OPEN_DASHBOARD: 'false' });
  const child = cp.spawn(process.execPath, ['-r', PROBE, ...botScript(bot)], {
    cwd: work,
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let err = '';
  await new Promise((resolve, reject) => {
    child.stderr.on('data', (c) => {
      err += c;
      if (/PERF-STARTUP/.test(err)) resolve();
    });
    child.once('exit', () => reject(new Error(`le bot s'est arrêté :\n${err.split('\n').slice(-10).join('\n')}`)));
  });
  const token = fs.readFileSync(path.join(work, 'data', 'dashboard-token'), 'utf8').trim();
  return {
    url: `http://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`,
    stop() {
      child.kill();
      try {
        fs.rmSync(work, { recursive: true, force: true });
      } catch (e) {}
    },
  };
}

/**
 * Un Chromium sans fenêtre : celui de `IMP_TEST_BROWSER`, celui de Playwright
 * s'il est installé, sinon Chrome ou Edge. `playwright-core` n'en télécharge
 * aucun ; les machines de GitHub Actions ont Chrome, un PC sous Windows a Edge.
 */
async function launchBrowser() {
  const { chromium } = require('playwright-core');
  const candidates = [
    process.env.IMP_TEST_BROWSER && { executablePath: process.env.IMP_TEST_BROWSER },
    {},
    fs.existsSync('/opt/pw-browsers/chromium') && { executablePath: '/opt/pw-browsers/chromium' },
    { channel: 'chrome' },
    { channel: 'msedge' },
  ].filter(Boolean);
  let failure;
  for (const options of candidates) {
    try {
      return await chromium.launch(options);
    } catch (err) {
      failure = err;
    }
  }
  throw new Error(`Aucun navigateur Chromium trouvé : ${failure.message}`);
}

module.exports = { startBot, launchBrowser };
