/**
 * Sous l'application de bureau, le bot ne se relance pas lui-même.
 *
 * Hors application, un redémarrage lance une instance détachée puis sort.
 * Sous l'application, cette instance lui échapperait : elle croirait le bot
 * mort, et n'aurait plus de prise sur lui pour l'éteindre avec la fenêtre. Le
 * bot sort donc avec le code 75 ; c'est l'application qui relance
 * (desktop/src/main/supervisor.ts).
 *
 * Ces cas tiennent le contrat des deux côtés : le code de sortie attendu par
 * l'application, et l'absence de tout processus détaché.
 */

const assert = require('assert');
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Un dossier de travail à soi, avant tout `require` : plusieurs modules fixent
// leurs chemins d'après `process.cwd()` au chargement.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-supervisor-'));
fs.mkdirSync(path.join(tempDir, 'data'), { recursive: true });
process.chdir(tempDir);

const supervisor = require(path.join(__dirname, '..', 'src', 'utils', 'supervisor'));
const systemHandlers = require(path.join(__dirname, '..', 'src', 'web', 'websocket', 'handlers', 'systemHandlers'));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ok    ${name}`);
    passed++;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed++;
  }
}

/** Un serveur web factice : restartProcess ne fait que le fermer. */
function fakeWebServer() {
  return { wss: { close() {} }, server: { close() {} } };
}

/**
 * Exécute `fn` en interceptant `process.exit` et `child_process.spawn`.
 * La sortie lève, pour couper court au reste de la fonction comme le ferait
 * la vraie.
 */
function intercept(fn) {
  const realExit = process.exit;
  const realSpawn = childProcess.spawn;
  const seen = { exitCode: null, spawned: 0 };
  // Seule la première sortie compte : la vraie ne rend pas la main, et le
  // `catch` de la fonction, qui rattrape l'exception levée ici pour imiter
  // cette coupure, appellerait sinon une seconde sortie en erreur.
  process.exit = (code) => {
    if (seen.exitCode === null) seen.exitCode = code;
    throw new Error('__exit__');
  };
  childProcess.spawn = () => {
    seen.spawned++;
    return { unref() {} };
  };
  try {
    fn();
  } catch (err) {
    if (err.message !== '__exit__') throw err;
  } finally {
    process.exit = realExit;
    childProcess.spawn = realSpawn;
  }
  return seen;
}

console.log("\nSupervision par l'application de bureau\n");

test('la supervision se lit dans IMP_SUPERVISOR=desktop, et nulle part ailleurs', () => {
  assert.strictEqual(supervisor.isSupervised({ IMP_SUPERVISOR: 'desktop' }), true);
  assert.strictEqual(supervisor.isSupervised({ IMP_SUPERVISOR: '1' }), false);
  assert.strictEqual(supervisor.isSupervised({}), false);
});

test('le code de relance est 75, distinct des sorties ordinaires du bot', () => {
  assert.strictEqual(supervisor.RESTART_EXIT_CODE, 75);
});

test('supervisé, un redémarrage sort en 75, sans rien détacher', () => {
  process.env.IMP_SUPERVISOR = 'desktop';
  try {
    const seen = intercept(() => systemHandlers.restartProcess(fakeWebServer()));
    assert.strictEqual(seen.exitCode, 75);
    assert.strictEqual(seen.spawned, 0);
  } finally {
    delete process.env.IMP_SUPERVISOR;
  }
});

test('hors application, le redémarrage se fait comme avant : instance détachée, sortie en 0', () => {
  const seen = intercept(() => systemHandlers.restartProcess(fakeWebServer()));
  assert.strictEqual(seen.exitCode, 0);
  assert.strictEqual(seen.spawned, 1);
});

// Windows refuse d'effacer le dossier courant d'un processus : on en sort d'abord.
process.chdir(__dirname);
fs.rmSync(tempDir, { recursive: true, force: true });

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
