/**
 * La mise en page du tableau de bord, dans un vrai navigateur, à six largeurs.
 *
 * Du téléphone à l'écran 1440p, cinq vues sont ouvertes : le tableau de bord,
 * les paramètres, le partage des commandes, la documentation et le journal des
 * modifications. À chaque fois :
 *
 *  - rien ne déborde de la fenêtre dans le sens de la largeur ;
 *  - aucun bouton ne se trouve hors de l'écran ;
 *  - aucune boîte ne coupe son contenu ;
 *  - la largeur sert : sur un grand écran, les réglages se rangent en colonnes.
 *
 * Une cellule de la grille suit la largeur de la fenêtre, le contenu d'une
 * boîte non : la grille s'étire là où il le faut (client/layoutPersistence.ts). Le
 * test vérifie aussi que la disposition enregistrée n'en est pas touchée.
 *
 * Usage : npm run test:layout [-- --captures <dossier>]
 * Demande Chrome, Edge ou un Chromium (tests/support/dashboardServer.js).
 */
/* global window, document, getComputedStyle, requestAnimationFrame -- fonctions exécutées dans la page. */
const fs = require('fs');
const path = require('path');
const { startBot, launchBrowser } = require('./support/dashboardServer');
const { parseArgs } = require('./perf/lib');

const SIZES = [
  { width: 390, height: 844, touch: true },
  { width: 420, height: 900 },
  { width: 1100, height: 1000 },
  { width: 1360, height: 860 },
  { width: 1600, height: 900 },
  { width: 2560, height: 1300 },
];

const VIEWS = [
  { name: 'tableau de bord', root: '.app-container', columns: false },
  { name: 'paramètres', root: '#settings-modal', open: 'btn-open-settings', body: '.settings-modal-body' },
  { name: 'partage', root: '#share-modal', open: 'btn-open-share', body: '.settings-modal-body' },
  { name: 'documentation', root: '#docs-modal', open: 'btn-open-docs' },
  { name: 'journal des modifications', root: '#changelog-modal', open: 'btn-open-changelog' },
];

let failed = 0;
let passed = 0;
const check = (label, ok, detail = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? ` — ${detail}` : ''}`);
};

/** Ce qui dépasse, dans la vue `selector`. Exécuté dans la page. */
function inspect(selector) {
  const root = document.querySelector(selector);
  const width = window.innerWidth;
  // Le tiroir, les fenêtres flottantes et les sommaires repliés attendent hors
  // de l'écran, comme les liens des pages suivantes de la documentation.
  const parked = (el) =>
    !!el.closest('.floating-video-window, .floating-logs-window, .drawer-panel, .docs-toc, .changelog-toc, .docs-link');
  const name = (el) => el.id || el.className.toString().split(' ')[0] || el.tagName;

  /** Un ancêtre qui défile en largeur rend l'élément accessible malgré tout. */
  const scrollsSideways = (el) => {
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };

  const offscreen = [...root.querySelectorAll('button, a[href], input, select, [role="button"]')]
    .filter((el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !parked(el))
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.left < -1 || r.right > width + 1) && !scrollsSideways(el);
    })
    .map(name);

  const cut = [...root.querySelectorAll('.card, .settings-section, .settings-modal-body')]
    .filter((el) => el.checkVisibility())
    .filter((el) => {
      const hidden = getComputedStyle(el);
      const tall = hidden.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 1;
      return tall || el.scrollWidth > el.clientWidth + 1;
    })
    .map((el) => `${name(el)} (${el.clientWidth}×${el.clientHeight} pour ${el.scrollWidth}×${el.scrollHeight})`);

  return { visible: root.checkVisibility(), page: document.documentElement.scrollWidth, offscreen, cut };
}

/** Part de la largeur de la fenêtre occupée par les rubriques, et nombre de colonnes. */
function measureColumns(selector) {
  const sections = [...document.querySelectorAll(`${selector} > *`)].filter((el) => el.offsetWidth > 0);
  const rects = sections.map((el) => el.getBoundingClientRect());
  const left = Math.min(...rects.map((r) => r.left));
  const right = Math.max(...rects.map((r) => r.right));
  return { share: (right - left) / window.innerWidth, columns: new Set(rects.map((r) => Math.round(r.left))).size };
}

/** Attend la fin des animations d'ouverture : en chemin, une fenêtre paraît plus étroite. */
const settled = (page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  );

async function openPage(browser, url, size, storage = {}) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    hasTouch: !!size.touch,
    isMobile: !!size.touch,
    locale: 'fr-FR',
  });
  await context.addInitScript((entries) => {
    if (window.sessionStorage.getItem('seeded')) return;
    window.sessionStorage.setItem('seeded', '1');
    Object.entries(entries).forEach(([key, value]) => localStorage.setItem(key, value));
  }, storage);
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  // Les polices et la traduction changent la hauteur des boîtes ; la grille se
  // réajuste à l'image suivante.
  await page.waitForTimeout(1500);
  return page;
}

async function checkSize(browser, url, size, captures) {
  const lines = [];
  const say = (label, ok, detail) => lines.push([`${size.width} px, ${label}`, ok, detail]);
  const page = await openPage(browser, url, size);

  for (const view of VIEWS) {
    if (view.open) {
      // Le journal et la documentation s'ouvrent depuis les paramètres, dont
      // la fenêtre reste dessous.
      await page.evaluate((id) => document.getElementById(id).click(), view.open);
      await page.waitForTimeout(300);
      await settled(page);
    }
    const seen = await page.evaluate(inspect, view.root);
    say(`${view.name} : la vue est affichée`, seen.visible);
    say(`${view.name} : rien ne déborde`, seen.page <= size.width, `page large de ${seen.page} px`);
    say(`${view.name} : aucun bouton hors de l'écran`, !seen.offscreen.length, seen.offscreen.join(', '));
    say(`${view.name} : aucun contenu coupé`, !seen.cut.length, seen.cut.join(', '));

    if (view.body && size.width >= 1100) {
      const { share, columns } = await page.evaluate(measureColumns, `${view.root} ${view.body}`);
      say(`${view.name} : la largeur sert`, share > 0.8, `${Math.round(share * 100)} % de la fenêtre`);
      say(`${view.name} : en colonnes`, columns >= 2, `${columns} colonne`);
    }
    if (captures) {
      const slug = view.name.normalize('NFD').replace(/[^a-z]+/gi, '-');
      await page.screenshot({ path: path.join(captures, `${slug}-${size.width}.png`) });
    }
    if (view.open) {
      await page.evaluate((root) => document.querySelector(root).classList.add('hidden'), view.root);
    }
  }
  await page.context().close();
  return lines;
}

/** Une disposition choisie sur grand écran traverse une petite fenêtre sans changer. */
async function checkSavedLayout(browser, url) {
  const lines = [];
  const layout = {
    'search-card': { colStart: 1, colSpan: 16, rowStart: 1, rowSpan: 6 },
    'player-card': { colStart: 17, colSpan: 18, rowStart: 1, rowSpan: 16 },
  };
  const page = await openPage(browser, url, SIZES[5], { dashboardLayout: JSON.stringify(layout) });
  /** La disposition enregistrée : une grille étirée qui la toucherait s'y verrait, au plus tard au geste final. */
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('dashboardLayout')));
  const read = async () => ({
    saved: (await stored())['search-card'].rowSpan,
    shown: await page.evaluate(() => Number(document.getElementById('search-card').style.gridRow.split('span')[1])),
  });
  /** Change la fenêtre, puis attend que la grille ait suivi. */
  const resize = async (width, height) => {
    const fitted = (w) => {
      const grid = document.getElementById('dashboard-grid');
      const cell = parseFloat(grid.style.getPropertyValue('--grid-cell-size'));
      return window.innerWidth === w && Math.abs(cell - (grid.clientWidth - 47 * 16) / 48) < 0.01;
    };
    await page.setViewportSize({ width, height });
    await page.waitForFunction(fitted, width);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  const wide = await read();
  await resize(1100, 1000);
  const narrow = await read();
  await resize(2560, 1300);
  const back = await read();
  lines.push(['fenêtre étroite : la boîte trop basse grandit', narrow.shown > wide.shown, `${narrow.shown} rangées`]);
  lines.push(['  … sans toucher à la disposition enregistrée', narrow.saved === 6, `${narrow.saved} rangées`]);
  lines.push(['  … et reprend sa taille sur un grand écran', back.shown === wide.shown, `${back.shown} rangées`]);

  // Déplacer une boîte sur une grille étirée : seule sa place change.
  await resize(1360, 860);
  const before = await stored();
  const box = await page.locator('#player-card .card-title').boundingBox();
  const target = await page.locator('#search-card').boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(target.x + 60, target.y + 40, { steps: 12 });
  await page.waitForTimeout(500);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await stored();
  const cut = (await page.evaluate(inspect, '.app-container')).cut;
  lines.push(["l'échange de deux boîtes passe par la grille étirée", after['player-card'].colStart === 1]);
  lines.push([
    '  … et garde les hauteurs enregistrées',
    ['player-card', 'search-card'].every((id) => after[id].rowSpan === before[id].rowSpan),
    JSON.stringify([after['player-card'], after['search-card']]),
  ]);
  lines.push(['  … sans rien couper', !cut.length, cut.join(', ')]);
  await page.context().close();
  return lines;
}

async function main() {
  const args = parseArgs();
  const captures = typeof args.captures === 'string' ? path.resolve(args.captures) : null;
  if (captures) fs.mkdirSync(captures, { recursive: true });

  console.log('\n=== Mise en page du tableau de bord ===\n');
  const browser = await launchBrowser();
  const bot = await startBot();
  try {
    const results = await Promise.all([
      ...SIZES.map((size) => checkSize(browser, bot.url, size, captures)),
      checkSavedLayout(browser, bot.url),
    ]);
    results.flat().forEach((line) => check(...line));
  } finally {
    await browser.close();
    bot.stop();
  }
  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
