/**
 * Vérifie ce qui empêche le navigateur de cesser de peindre.
 *
 * Un élément promu en calque de composition est peint à part, et cette peinture
 * occupe de la mémoire que le navigateur reprend quand elle vient à manquer. Il
 * cesse alors simplement de dessiner : le cadre reste, le contenu disparaît. Le
 * symptôme est le même partout, la cause diffère.
 *
 *  - Sur Firefox mobile, la pénurie venait du nombre : trois barres par ligne de
 *    liste, soixante calques pour vingt titres, et la pénurie débordait jusque
 *    sur le texte des menus déroulants.
 *
 *  - Sur Safari, sur un Mac de bureau, WebKit détache la mémoire de peinture des
 *    calques éloignés de la fenêtre et ne la rattache pas toujours : un invité a
 *    vu disparaître les chiffres de la roulette de vitesse après un aller-retour
 *    vers le bas de la page.
 *
 * Aucune des règles écrites pour le premier cas ne se voyait dans le second :
 * toutes sont conditionnées au mode tactile, et un Mac de bureau est en mode
 * ordinateur. Le moteur est devenu un second déclencheur.
 *
 * Ce que ce test tient, et qu'aucune relecture ne rattrape :
 *
 *  - **Le moteur est reconnu sans lire la chaîne d'agent.** Elle se déguise ;
 *    `GestureEvent` non, et il répond vrai pour tout navigateur sur iOS, qui
 *    sont tous WebKit quelle que soit leur marque.
 *
 *  - **Aucune promotion permanente n'échappe à la règle.** Le test relit les
 *    feuilles de style et exige que chaque `will-change: transform` durable y
 *    soit désamorcé. Une barre ajoutée demain sans son pendant ici ferait
 *    revenir le symptôme chez un seul navigateur, des mois plus tard.
 *
 *  - **Ce qui coûte un mouvement reste au seul mode tactile.** Retirer
 *    l'animation de la pochette ou le flou des menus se voit ; ces règles-là ne
 *    sont pas étendues tant que rien ne prouve qu'il le faille. Le test le
 *    retient, pour qu'on ne l'étende pas par inadvertance.
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CSS_DIR = path.join(ROOT, 'src', 'web', 'public', 'css');

let failed = 0;
let passed = 0;
const check = (label, ok, detail = '') => {
  if (ok) {
    passed++;
    console.log(`  ok    ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
};

const readCss = (f) => fs.readFileSync(path.join(CSS_DIR, f), 'utf8');

/** Les feuilles où un calque peut naître. */
const SHEETS = [
  'base.css',
  'components.css',
  'device.css',
  'drawer.css',
  'layout.css',
  'modals.css',
  'player.css',
  'quality.css',
  'queue.css',
  'video.css',
];

/**
 * Découpe une feuille en règles, commentaires ôtés des sélecteurs.
 *
 * Suffisant ici : ces feuilles n'imbriquent pas, hors `@media` et `@supports`
 * dont l'ouverture ne porte pas de déclaration et ressort donc avec un corps
 * vide.
 *
 * @returns {{ selectors: string[], body: string }[]}
 */
function parseRules(source) {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(withoutComments))) {
    out.push({
      selectors: m[1]
        .split(',')
        .map((s) => s.trim().replace(/\s+/g, ' ').replace(/'/g, '"'))
        .filter(Boolean),
      body: m[2],
    });
  }
  return out;
}

/**
 * Exécute deviceMode.js dans un DOM simulé, et rend les attributs posés.
 * @param {{ gestures?: boolean }} env
 */
function loadDevice({ gestures = false } = {}) {
  const attrs = {};
  const fakeWindow = {
    matchMedia: () => ({ matches: false }),
    innerWidth: 1600,
    innerHeight: 900,
    addEventListener() {},
    screen: { width: 1600, height: 900 },
  };
  // Safari expose cette interface — les gestes de pincement —, et elle seule
  // le distingue sans passer par la chaîne d'agent.
  if (gestures) fakeWindow.GestureEvent = function GestureEvent() {};

  const context = {
    window: fakeWindow,
    document: {
      documentElement: {
        setAttribute: (k, v) => {
          attrs[k] = v;
        },
        removeAttribute: (k) => {
          delete attrs[k];
        },
      },
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { maxTouchPoints: 0 },
    screen: { width: 1600, height: 900 },
    console,
    setTimeout,
    clearTimeout,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'web', 'public', 'js', 'deviceMode.js'), 'utf8'), context);

  return attrs;
}

console.log('\n=== Le budget de composition ===\n');

// ───────────────────── Reconnaître le moteur ─────────────────────

console.log('Le moteur est nommé sur la racine\n');

{
  const safari = loadDevice({ gestures: true });
  const other = loadDevice({ gestures: false });

  check('Safari est reconnu', safari['data-engine'] === 'webkit', String(safari['data-engine']));
  check('  … et lui seul', other['data-engine'] === undefined, String(other['data-engine']));
  check(
    "  … sans lire la chaîne d'agent",
    !fs.readFileSync(path.join(ROOT, 'src', 'web', 'public', 'js', 'deviceMode.js'), 'utf8').includes('userAgent'),
    "elle se déguise, l'interface non",
  );
  check(
    "le mode d'appareil n'en est pas troublé",
    safari['data-device-mode'] === 'desktop' && safari['data-touch-mode'] === 'false',
    'un Mac de bureau reste un ordinateur',
  );
}

// ───────────────── Aucune promotion durable n'échappe ─────────────────

console.log('\nChaque calque permanent est désamorcé pour WebKit\n');

/*
 * Ces deux-là n'existent que le temps d'un glissement : l'élément porte la
 * classe pendant le geste et la perd en le lâchant. Un calque qui vit deux
 * secondes ne pèse sur aucun budget, et l'indication sert là où elle est.
 */
const TRANSIENT = ['.drawer-widget.widget-dragging', '.drag-preview'];

const promoted = [];
for (const f of SHEETS) {
  for (const r of parseRules(readCss(f))) {
    if (!/will-change:\s*transform/.test(r.body)) continue;
    for (const s of r.selectors) promoted.push({ sheet: f, selector: s });
  }
}

check('des calques permanents existent bien', promoted.length >= 6, `${promoted.length} sélecteurs promus`);

// Ce que device.css rend au calque commun, par sélecteur exact.
const defused = { touch: new Set(), webkit: new Set() };
for (const r of parseRules(readCss('device.css'))) {
  if (!/will-change:\s*auto/.test(r.body)) continue;
  for (const s of r.selectors) {
    const touch = s.match(/^\[data-touch-mode="true"\]\s+(.*)$/);
    const webkit = s.match(/^\[data-engine="webkit"\]\s+(.*)$/);
    if (touch) defused.touch.add(touch[1]);
    if (webkit) defused.webkit.add(webkit[1]);
  }
}

const lasting = promoted.filter((p) => !TRANSIENT.includes(p.selector));
const forgotten = lasting.filter((p) => !defused.webkit.has(p.selector));

check(
  'tous sont désamorcés sur WebKit',
  forgotten.length === 0,
  forgotten.length
    ? forgotten.map((p) => `${p.selector} (${p.sheet})`).join(', ')
    : lasting.map((p) => p.selector).join(', '),
);
check(
  '  … et le mode tactile garde les siens',
  lasting.every((p) => defused.touch.has(p.selector)),
  'le premier remède ne doit pas partir avec le second',
);
check(
  "  … tandis que le calque d'un glissement est laissé tel quel",
  TRANSIENT.every((s) => !defused.webkit.has(s)),
  'deux secondes de calque ne pèsent sur aucun budget',
);

// ───────────────── Les deux éléments que l'invité a nommés ─────────────────

console.log("\nCe que l'invité sur Safari a vu disparaître\n");

{
  const componentsCss = readCss('components.css');
  const playerCss = readCss('player.css');

  check(
    'la roulette de vitesse porte bien les chiffres',
    /\.speed-pad-track\s*\{[^}]*\}/.test(componentsCss) && /\.speed-value\s*\{/.test(componentsCss),
    '.speed-value vit dans .speed-pad-track',
  );
  check("  … et c'est elle qui était promue", defused.webkit.has('.speed-pad-track'));

  check(
    'la barre de progression de « En cours de lecture » aussi',
    /\.progress-fill\s*\{[^}]*will-change:\s*transform/.test(playerCss) && defused.webkit.has('.progress-fill'),
  );
}

// ───────────────── Ce qui coûte un mouvement reste au doigt ─────────────────

console.log("\nCe qui se verrait n'est pas étendu\n");

{
  const device = readCss('device.css');
  const forWebkit = (pattern) => new RegExp(`\\[data-engine=["']webkit["']\\][^,{]*${pattern}`).test(device);

  check(
    "l'animation de la pochette tourne toujours sur Safari",
    !forWebkit('\\.thumbnail-wrapper'),
    'le disque qui tourne est une fonctionnalité, pas un effet de bord',
  );
  check("  … et l'icône de repli avec elle", !forWebkit('\\.icon-disc'));
  check(
    'le flou des menus déroulants est conservé',
    !forWebkit('\\.custom-select-trigger'),
    "le verre se voit, et rien ne dit encore qu'il faille le retirer",
  );
  check(
    'les listes gardent leur défilement propre',
    !forWebkit('\\.playlist-queue'),
    "le supprimer changerait la mise en page d'un écran de bureau",
  );

  check(
    'ces remèdes-là restent offerts au mode tactile',
    /\[data-touch-mode=["']true["']\] \.thumbnail-wrapper\.anim-mode-spin/.test(device) &&
      /\[data-touch-mode=["']true["']\] \.custom-select-trigger/.test(device),
    "rien n'a été déplacé, seulement ajouté",
  );
}

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed ? 1 : 0);
