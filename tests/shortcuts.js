/**
 * Vérifie les raccourcis communs — le vrai client/shortcuts.ts, dans un DOM simulé.
 *
 *  - `Ctrl` + `,` ouvre et ferme les paramètres, et les retrouve sous un lecteur ;
 *  - `F1` ouvre et ferme la documentation ;
 *  - `Ctrl` + `F` n'est pris que dans l'application : un navigateur garde sa
 *    recherche dans la page ;
 *  - rien ne passe derrière une fenêtre qui attend une réponse ;
 *  - la liste des paramètres est traduite dans les quatre langues.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { clientScript, clientSource } = require('./support/clientModule');

const PUBLIC = path.join(__dirname, '..', 'src', 'web', 'public');
const read = (...parts) => fs.readFileSync(path.join(PUBLIC, ...parts), 'utf8');
const SOURCE = clientScript('shortcuts');
const MARKUP = read('index.html');

let failed = 0;
let passed = 0;
const check = (label, ok, detail = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? 'ok   ' : 'FAIL '} ${label}${detail ? ` — ${detail}` : ''}`);
};

/** `open` : les fenêtres ouvertes au départ. `busy` : une confirmation attend. */
function mount({ app = true, open = [], busy = false, gate = false } = {}) {
  const shown = new Set(open);
  const focused = [];
  const removed = [];
  let listener = null;
  const actions = {
    'btn-open-settings': () => shown.add('settings-modal'),
    'btn-close-settings': () => shown.delete('settings-modal'),
  };
  const element = (id) => ({
    classList: { contains: () => !shown.has(id) },
    click: () => actions[id](),
    scrollIntoView: () => {},
    focus: () => focused.push(id),
    select: () => {},
  });
  const close = (id) => () => shown.delete(id);
  const window = {
    MusicPlayer: {
      openDocsModal: () => shown.add('docs-modal'),
      closeDocsModal: close('docs-modal'),
      closeChangelogModal: close('changelog-modal'),
    },
  };
  if (app) window.impDesktop = {};
  vm.runInNewContext(SOURCE, {
    window,
    document: {
      getElementById: element,
      querySelector: () => (busy ? {} : null),
      querySelectorAll: () => [{ remove: () => removed.push('row') }],
      body: { classList: { contains: () => gate } },
      addEventListener: (type, fn) => (listener = fn),
    },
  });
  /** Frappe une touche ; dit si la page l'a gardée pour elle. */
  const press = (key, { ctrl = false, repeat = false, shift = false } = {}) => {
    let taken = false;
    listener({
      key,
      ctrlKey: ctrl,
      metaKey: false,
      altKey: false,
      shiftKey: shift,
      repeat,
      preventDefault: () => (taken = true),
    });
    return taken;
  };
  return { press, focused, removed, open: () => [...shown].sort().join(',') };
}

console.log('\n=== Raccourcis clavier ===\n');

const CTRL = { ctrl: true };
let page = mount();
check('Ctrl+, ouvre les paramètres', page.press(',', CTRL) && page.open() === 'settings-modal');
check('  … et les ferme', page.press(',', CTRL) && page.open() === '');
check(
  '  … une touche maintenue ne les fait pas clignoter',
  page.press(',', { ctrl: true, repeat: true }) && !page.open(),
);
check('une virgule seule reste une virgule', !page.press(',') && !page.open());

page = mount({ open: ['settings-modal', 'docs-modal'] });
page.press(',', CTRL);
check('Ctrl+, retrouve les paramètres sous la documentation', page.open() === 'settings-modal', page.open());

page = mount();
check('F1 ouvre la documentation', page.press('F1') && page.open() === 'docs-modal');
check('  … et la ferme', page.press('F1') && page.open() === '');
page = mount({ open: ['settings-modal', 'changelog-modal'] });
page.press('F1');
check('F1 remplace le journal des modifications', page.open() === 'docs-modal,settings-modal', page.open());

page = mount();
check('Ctrl+F mène au champ de recherche', page.press('f', CTRL) && page.focused.join() === 'search-input');
page = mount({ open: ['settings-modal', 'changelog-modal'] });
page.press('F', CTRL);
check('  … à celui du journal quand il est ouvert', page.focused.join() === 'changelog-search-input');
page = mount({ open: ['settings-modal'] });
page.press('f', CTRL);
check('  … et à aucun derrière les paramètres', !page.focused.length);

page = mount({ app: false });
check('un navigateur garde son Ctrl+F', !page.press('f', CTRL) && !page.focused.length);
check('  … et ne voit pas les raccourcis de l’application', page.removed.length > 0);
check('  … mais Ctrl+, y marche aussi', page.press(',', CTRL) && page.open() === 'settings-modal');

for (const [name, options] of [
  ['une confirmation', { busy: true }],
  ['la connexion', { gate: true }],
]) {
  page = mount(options);
  page.press(',', CTRL);
  page.press('F1');
  page.press('f', CTRL);
  check(`rien ne passe derrière ${name}`, !page.open() && !page.focused.length);
}

const section = MARKUP.slice(MARKUP.indexOf('id="shortcuts-section"'), MARKUP.indexOf('id="config-section"'));
const keys = [...section.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
check('la liste figure dans les paramètres', keys.length >= 14, `${keys.length} libellés`);
for (const lang of ['fr', 'en', 'es', 'de']) {
  const texts = JSON.parse(read('locales', `${lang}.json`));
  const missing = keys.filter((key) => !texts[key]);
  check(`${lang} : tous les libellés sont traduits`, !missing.length, missing.join(', '));
}

// Ctrl+F et Ctrl+0 ne doivent pas passer pour les touches F et 0 de la vidéo.
check(
  'les touches de la vidéo ignorent Ctrl',
  /if \(e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey\) return;/.test(clientSource('video')),
);

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed ? 1 : 0);
