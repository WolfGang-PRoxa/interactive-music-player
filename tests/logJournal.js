/**
 * Vérifie le journal sur disque — utils/logCore.js et utils/logger.js.
 *
 * Le standard « Erreurs et logs » : un fichier `interactive-music-player.log`
 * en rotation (trois fichiers d'environ 1 Mo), date, niveau et version sur
 * chaque ligne, jamais de jeton, de mot de passe ni de clé.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const core = require('../src/utils/logCore');
const { Logger } = require('../src/utils/logger');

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

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'imp-log-'));

console.log('\n=== Journal sur disque ===\n');

// --- Une ligne ---
{
  const line = core.formatLine({
    date: new Date(2026, 11, 11, 15, 2, 11, 42),
    level: 'error',
    version: '0.2.0',
    scope: 'bot',
    message: 'Premier\nSecond',
  });
  check(
    'date, niveau, version et partie sur chaque ligne',
    line.startsWith('2026-12-11 15:02:11.042 ERROR v0.2.0 [bot] Premier'),
    line.split('\n')[0],
  );
  check('la suite d’un message est décalée', line.includes('\n    Second\n'));
  check(
    '« success » s’écrit INFO',
    core.formatLine({ level: 'success', version: '1', message: 'x' }).includes(' INFO  v1 x'),
  );
  check(
    'un message démesuré est coupé',
    core.formatLine({ level: 'info', version: '1', message: 'a'.repeat(40000) }).length < 17000,
  );
}

// --- Masquage ---
{
  const discord = ['MTE5ODc2NTQzMjEwOTg3NjU0Mw', 'GaBcDe', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('.');
  const cases = [
    ['jeton Discord', `Login with ${discord} failed`, discord],
    ['affectation d’un .env', 'DISCORD_TOKEN=un-secret-quelconque', 'un-secret-quelconque'],
    ['paramètre d’adresse', 'http://127.0.0.1:3000/?token=abcdef0123456789', 'abcdef0123456789'],
    ['en-tête Authorization', 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz', 'abcdefghijklmnopqrstuvwxyz'],
    ['en-tête Bot', 'Authorization: Bot abcdefghijklmnopqrstuvwxyz', 'abcdefghijklmnopqrstuvwxyz'],
    ['jeton GitHub', 'ghp_abcdefghijklmnopqrstuvwxyz0123', 'abcdefghijklmnopqrstuvwxyz0123'],
    ['jeton de tunnel Cloudflare', `cloudflared --token eyJ${'A'.repeat(60)}`, 'A'.repeat(60)],
    ['champ JSON', '{"client_secret":"tres-secret-123"}', 'tres-secret-123'],
  ];
  for (const [label, text, secret] of cases) {
    const out = core.redact(text);
    check(`masque : ${label}`, !out.includes(secret), out);
  }
  const known = core.redact('valeur maison: zz-unknown-format-zz', { secrets: ['zz-unknown-format-zz'] });
  check('masque une valeur connue quel que soit son format', known === 'valeur maison: ***', known);
  const secrets = core.secretsFromEnv({ DASHBOARD_TOKEN: 'abcdefgh1234', LOG_LEVEL: 'debug', SHORT_TOKEN: 'abc' });
  check(
    'les secrets de l’environnement : par leur nom, et assez longs',
    secrets.length === 1 && secrets[0] === 'abcdefgh1234',
    JSON.stringify(secrets),
  );
  const home = core.redact('C:\\Users\\Romain\\AppData\\Roaming\\x', { home: 'C:\\Users\\Romain' });
  check('le dossier personnel devient %USERPROFILE%', home === '%USERPROFILE%\\AppData\\Roaming\\x', home);
  check('un texte ordinaire passe intact', core.redact('Playing track 3 of 12') === 'Playing track 3 of 12');
}

// --- Rotation ---
{
  const dir = tempDir();
  const file = core.createLogFile({ dir, maxBytes: 100 });
  for (let i = 0; i < 12; i++) file.write(`${String(i).padStart(2, '0')} ${'x'.repeat(40)}\n`);
  const names = fs.readdirSync(dir).sort();
  check(
    'trois fichiers au plus, nommés comme le veut le standard',
    JSON.stringify(names) ===
      JSON.stringify([
        'interactive-music-player.1.log',
        'interactive-music-player.2.log',
        'interactive-music-player.log',
      ]),
    names.join(', '),
  );
  check(
    'aucun fichier ne dépasse la taille fixée',
    names.every((n) => fs.statSync(path.join(dir, n)).size <= 100),
  );
  const tail = file.tail(4);
  check(
    'les dernières lignes, en remontant dans l’ancien fichier',
    tail.length === 4 && tail[3].startsWith('11 ') && tail[0].startsWith('08 '),
    tail.map((l) => l.slice(0, 2)).join(','),
  );

  // Un second écrivain (l'autre processus) voit la rotation du premier.
  const other = core.createLogFile({ dir, maxBytes: 100 });
  other.write(`12 ${'y'.repeat(40)}\n`);
  file.write(`13 ${'z'.repeat(40)}\n`);
  const current = fs.readFileSync(path.join(dir, 'interactive-music-player.log'), 'utf8');
  check('deux écrivains partagent le même fichier sans le faire grossir', current.length <= 100, `${current.length} o`);
}

// --- Anciens journaux ---
{
  const dir = tempDir();
  for (const name of ['2026-11-28_19-20-00.log', 'latest.log', 'desktop-process.log', 'notes.txt']) {
    fs.writeFileSync(path.join(dir, name), 'x');
  }
  const removed = core.removeLegacyLogs(dir);
  check(
    'les journaux de la 0.1.0 sont supprimés, rien d’autre',
    removed === 3 && fs.readdirSync(dir).join() === 'notes.txt',
    fs.readdirSync(dir).join(),
  );
}

// --- Le logger du bot ---
{
  const dir = tempDir();
  const previous = process.env.IMP_TEST_TOKEN;
  process.env.IMP_TEST_TOKEN = 'jeton-de-test-1234';
  const logger = new Logger();
  logger.configure({ dir, level: 'info', version: '9.9.9', echo: false });
  logger.debug('trop bavard');
  logger.error('Échec avec jeton-de-test-1234', new Error('boum'));
  logger.flush();
  const text = fs.readFileSync(path.join(dir, 'interactive-music-player.log'), 'utf8');
  check('le logger écrit la version sur chaque ligne', /^\S+ \S+ INFO {2}v9\.9\.9 \[bot\]/m.test(text));
  check('le niveau choisi filtre aussi le fichier', !text.includes('trop bavard'));
  check('une erreur garde sa pile', /ERROR v9\.9\.9 \[bot\] Échec avec \*\*\* Error: boum\n +at /.test(text));
  check('un secret de l’environnement n’atteint pas le disque', !text.includes('jeton-de-test-1234'));
  const history = logger.getHistory();
  check(
    '… ni le terminal du tableau de bord',
    history.every((entry) => !entry.text.includes('jeton-de-test-1234')),
  );
  logger.addSecret('secret-du-tableau-de-bord');
  logger.info('cookie secret-du-tableau-de-bord');
  check('un secret ajouté ensuite est masqué', logger.tail(1)[0].endsWith('cookie ***'), logger.tail(1)[0]);
  process.removeListener('exit', logger._onExit);
  if (previous === undefined) delete process.env.IMP_TEST_TOKEN;
  else process.env.IMP_TEST_TOKEN = previous;
}

// --- Signaler un problème ---
{
  const report = require('../src/web/report');
  const url = new URL(
    report.issueUrl({ version: 'v0.2.0', system: 'Windows_NT 10.0 x64', logLines: ['ligne 1', 'ligne 2'] }),
  );
  check(
    'la page « New issue » du dépôt',
    url.origin + url.pathname === 'https://github.com/WolfGang-PRoxa/interactive-music-player/issues/new',
  );
  const body = url.searchParams.get('body');
  check(
    '… remplie avec la version, le système et le journal',
    body.includes('v0.2.0') && body.includes('Windows_NT') && body.includes('ligne 2'),
  );
  const long = Array.from({ length: 400 }, (_, i) => `ligne ${i} ${'x'.repeat(40)}`);
  const fitted = report.fitBody({ version: 'v1', system: 's', logLines: long });
  check(
    'trop long, le corps garde les lignes les plus récentes',
    fitted.length <= report.MAX_BODY && fitted.includes('ligne 399') && !fitted.includes('ligne 0 '),
  );
}

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed === 0 ? 0 : 1);
