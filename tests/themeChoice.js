/**
 * Vérifie le choix du thème — le vrai client/theme.ts, exécuté dans un DOM simulé.
 *
 * Quatre choses ne se voient pas dans un diff :
 *
 *  - qui n'a jamais choisi suit le système, et change avec lui ;
 *  - un thème choisi avant l'arrivée du réglage (clé `appTheme`) est gardé ;
 *  - un réglage fin enregistré passe devant le système, et un choix l'efface ;
 *  - la fenêtre de l'application apprend le choix, pas ce qui s'affiche :
 *    lui dire « clair » en « selon le système » la détacherait de Windows.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { clientScript, clientText } = require('./support/clientModule');

const PUBLIC = path.join(__dirname, '..', 'src', 'web', 'public');
const MARKUP = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');

let failed = 0;
let passed = 0;
const check = (label, ok, detail = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? 'ok   ' : 'FAIL '} ${label}${detail ? ` — ${detail}` : ''}`);
};

function mount({ stored = {}, systemLight = false, storageRefused = false, app = true } = {}) {
  const store = new Map(Object.entries(stored));
  const attrs = {};
  const told = [];
  const shown = [];
  let onSystemChange = null;
  const media = {
    matches: systemLight,
    addEventListener: (type, fn) => {
      onSystemChange = fn;
    },
  };
  const refuse = () => {
    throw new Error('refused');
  };
  const window = {
    matchMedia: () => media,
  };
  if (app) window.impDesktop = { setTheme: (choice) => told.push(choice) };
  const context = vm.createContext({
    window,
    document: { documentElement: { setAttribute: (k, v) => (attrs[k] = v) } },
    localStorage: storageRefused
      ? { getItem: refuse, setItem: refuse, removeItem: refuse }
      : {
          getItem: (k) => (store.has(k) ? store.get(k) : null),
          setItem: (k, v) => store.set(k, String(v)),
          removeItem: (k) => store.delete(k),
        },
  });
  vm.runInContext(clientScript('theme'), context);
  window.MusicPlayer.theme.paintWith({ applyAppearance: (theme) => shown.push(theme), clearBlend() {} });
  return {
    theme: window.MusicPlayer.theme,
    shown: () => attrs['data-theme'],
    appearance: shown,
    told,
    store,
    system(light) {
      media.matches = light;
      onSystemChange();
    },
  };
}

console.log('\n=== Le choix du thème ===\n');

{
  const s = mount({ systemLight: true });
  check('sans choix, le tableau de bord suit le système', s.theme.getChoice() === 'system' && s.shown() === 'light');
  s.system(false);
  check('  … et change avec lui, sans rechargement', s.shown() === 'dark' && s.appearance.at(-1) === 'dark');
  check("  … la fenêtre de l'application est rendue au système", s.told.join() === 'system');
}
{
  const s = mount({ stored: { appTheme: 'dark' }, systemLight: true });
  check('un thème choisi auparavant est gardé', s.theme.getChoice() === 'dark' && s.shown() === 'dark');
  s.system(true);
  check('  … quoi que fasse le système', s.shown() === 'dark');
  s.theme.set('system');
  check('  … jusqu’à ce qu’on rende la main au système', s.shown() === 'light' && s.store.get('appTheme') === 'system');
  check('  … et la fenêtre suit', s.told.join() === 'dark,system');
}
{
  const s = mount({ stored: { appThemeBlend: '70' } });
  check('un réglage fin passe devant le système', s.theme.getChoice() === 'light' && s.shown() === 'light');
  s.system(false);
  check('  … et n’en bouge pas', s.shown() === 'light');
  const seen = [];
  s.theme.onChange((choice) => seen.push(choice));
  s.theme.set('dark');
  check('  … un choix l’efface', !s.store.has('appThemeBlend') && s.shown() === 'dark' && seen.at(-1) === 'dark');
}
{
  const s = mount({ storageRefused: true, app: false });
  s.theme.set('light');
  check('stockage refusé : le choix vaut pour la session', s.theme.getChoice() === 'light' && s.shown() === 'light');
}
{
  const s = mount();
  check('une valeur inconnue est refusée', s.theme.set('rose') === false && s.theme.getChoice() === 'system');
}

const head = MARKUP.slice(0, MARKUP.indexOf('</head>'));
check(
  'le thème est posé avant le premier rendu',
  head.includes('<script src="build/head.js"></script>') && /^startTheme\(\);/m.test(clientText('head')),
  "chargé dans l'en-tête",
);
for (const lang of ['fr', 'en', 'es', 'de']) {
  const words = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', `${lang}.json`), 'utf8'));
  const missing = ['select_theme', 'theme_system', 'theme_system_windows', 'theme_light', 'theme_dark'].filter(
    (key) => !words[key],
  );
  check(`traduit (${lang})`, missing.length === 0, missing.join(', '));
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
