/**
 * Vérifie utils/relocate.js : après un déplacement du dossier des fichiers,
 * les playlists retrouvent leurs imports.
 */
const path = require('path');

const { relocatedPath, relocateMovedFiles } = require('../src/utils/relocate');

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

console.log('\n=== Fichiers déplacés ===\n');

const dirs = {
  uploads: path.join('/nouveau', 'uploads'),
  downloads: path.join('/nouveau', 'downloads'),
  cache: path.join('/nouveau', 'cache'),
};
const present = new Set([
  path.join(dirs.uploads, '3f2a9b1c4d5e-titre.mp3'),
  path.join(dirs.downloads, 'piste.flac'),
  '/ailleurs/existe.mp3',
]);
const exists = (p) => present.has(p);

check(
  'un import absent est retrouvé dans le dossier actuel',
  relocatedPath('/ancien/uploads/3f2a9b1c4d5e-titre.mp3', dirs, exists) ===
    path.join(dirs.uploads, '3f2a9b1c4d5e-titre.mp3'),
);
check(
  '… même écrit sous Windows',
  relocatedPath('C:\\Users\\R\\AppData\\Local\\IMP\\downloads\\piste.flac', dirs, exists) ===
    path.join(dirs.downloads, 'piste.flac'),
);
check("un chemin qui existe n'est pas touché", relocatedPath('/ailleurs/existe.mp3', dirs, exists) === null);
check(
  "un fichier hors des dossiers de l'application n'est pas touché",
  relocatedPath('/musique/3f2a9b1c4d5e-titre.mp3', dirs, exists) === null,
);
check("une adresse n'est pas un chemin", relocatedPath('https://example.com/uploads/a.mp3', dirs, exists) === null);
check('un import introuvable reste tel quel', relocatedPath('/ancien/uploads/perdu.mp3', dirs, exists) === null);

const data = {
  global: {
    playlists: [
      {
        tracks: [
          { url: '/ancien/uploads/3f2a9b1c4d5e-titre.mp3', title: 'Titre' },
          { url: 'https://www.youtube.com/watch?v=x', title: 'En ligne' },
        ],
      },
    ],
  },
  guilds: [{ queue: [{ url: '/ancien/downloads/piste.flac' }] }],
};
const count = relocateMovedFiles(data, { dirs, exists });
check('les playlists et la file sont réécrites en place', count === 2, String(count));
check(
  '… avec les bons chemins',
  data.global.playlists[0].tracks[0].url === path.join(dirs.uploads, '3f2a9b1c4d5e-titre.mp3') &&
    data.guilds[0].queue[0].url === path.join(dirs.downloads, 'piste.flac') &&
    data.global.playlists[0].tracks[1].url === 'https://www.youtube.com/watch?v=x',
);
check('un second passage ne change plus rien', relocateMovedFiles(data, { dirs, exists }) === 0);

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
process.exit(failed === 0 ? 0 : 1);
