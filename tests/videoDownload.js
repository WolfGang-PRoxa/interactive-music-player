/**
 * Vérifie le téléchargement en vidéo, et l'image noire quand il n'y en a pas.
 *
 * Le menu « Format » de la boîte d'ajout ne proposait que des conteneurs
 * sonores, et pour une raison honnête : le téléchargement vers le disque passait
 * par la résolution audio du préchargeur, si bien que proposer MP4 aurait promis
 * une image que rien n'allait chercher.
 *
 * Trois choses portent le sens, et deux ne se lisent pas dans un diff.
 *
 *  - **Une source sans image n'est pas un échec.** Un enregistrement mis en
 *    ligne sans clip n'a pas de vidéo ; refuser de le télécharger pour cette
 *    raison répondrait à côté de la demande. On fabrique alors une image noire,
 *    et le son y est intact.
 *
 *  - **L'image existante n'est jamais réencodée.** La recopier garde la qualité
 *    qu'on venait chercher, et prend cent fois moins de temps.
 *
 *  - **Le repli reste dans sa famille.** Un MP3 rendu à qui a demandé une vidéo
 *    n'irait pas se ranger là où on l'attend.
 *
 * L'image noire est éprouvée pour de vrai : ffmpeg est lancé avec les arguments
 * que le module produit, et le fichier obtenu est relu. C'est le seul moyen de
 * savoir que la ligne de commande tient — un argument mal placé ne se voit pas.
 */
const fs = require('fs');
const os = require('os');
const cp = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const formats = require(path.join(ROOT, 'src', 'utils', 'downloadFormats.ts'));
const videoSource = require(path.join(ROOT, 'src', 'audio', 'videoSource.ts'));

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

const ffmpeg = require('ffmpeg-static');
const { clientSource } = require('./support/clientModule');
const box = fs.mkdtempSync(path.join(os.tmpdir(), 'video-dl-'));

/** Lance ffmpeg et rend son code de sortie. */
function run(args) {
  const res = cp.spawnSync(ffmpeg, args, { windowsHide: true, encoding: 'utf8' });
  return { code: res.status, err: (res.stderr || '').slice(-400) };
}

/** Interroge un fichier : quels flux, quelle durée. */
function probe(file) {
  const bin = ffmpeg.replace(/ffmpeg(\.exe)?$/i, (m) => m.replace('ffmpeg', 'ffprobe'));
  const args = [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,codec_name,width,height',
    '-show_entries',
    'format=duration',
    '-of',
    'json',
    file,
  ];
  const res = cp.spawnSync(fs.existsSync(bin) ? bin : 'ffprobe', args, { windowsHide: true, encoding: 'utf8' });
  try {
    return JSON.parse(res.stdout);
  } catch (e) {
    return null;
  }
}

console.log('\n=== Le téléchargement en vidéo ===\n');

// ───────────────────── Les conteneurs ─────────────────────

console.log('Ce que le module distingue\n');

{
  check('les conteneurs vidéo sont reconnus comme tels', formats.isVideo('mp4') && formats.isVideo('mkv'));
  check(
    '  … et les conteneurs sonores ne le sont pas',
    !formats.isVideo('mp3') && !formats.isVideo('flac') && !formats.isVideo('webm'),
    'WEBM reste audio : la clé est déjà prise',
  );

  check(
    'le menu peut proposer les deux familles',
    formats.EXTENSIONS.includes('mp4') && formats.EXTENSIONS.includes('mp3'),
  );

  /*
   * Le piège que l'élargissement de EXTENSIONS avait ouvert.
   *
   * `encodeArgs` validait contre cette liste, puis cherchait un codec dans la
   * table audio : « mp4 » y passait la validation et plantait juste après, sur
   * une entrée inexistante.
   */
  const audioOnVideo = formats.encodeArgs('mp4', 320);
  check(
    "un conteneur vidéo demandé à l'encodeur audio ne casse rien",
    audioOnVideo.ext === '.mp3',
    'il retombe sur le repli plutôt que de chercher un codec absent',
  );
}

{
  const copy = formats.videoEncodeArgs('mp4', 192);
  check(
    'une image existante est recopiée, jamais réencodée',
    copy.args.join(' ').includes('-c:v copy'),
    "la réencoder perdrait ce qu'on venait chercher",
  );

  const black = formats.videoEncodeArgs('mp4', 192, { still: true });
  check(
    'une image fabriquée est encodée, et cadrée sur le son',
    black.args.includes('-shortest') && black.args.join(' ').includes('libx264'),
    'sans -shortest le noir tournerait indéfiniment',
  );

  check('MP4 remonte ses tables en tête', copy.args.join(' ').includes('-movflags +faststart'));
  check("  … ce que MKV n'a pas à faire", !formats.videoEncodeArgs('mkv', 192).args.join(' ').includes('movflags'));
}

// ───────────────────── L'image noire, pour de vrai ─────────────────────

console.log("\nL'image noire, produite et relue\n");

{
  const audioFile = path.join(box, 'son.wav');
  const done = run([
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=3',
    '-ar',
    '44100',
    '-ac',
    '1',
    '-y',
    audioFile,
  ]);
  check("un son d'essai est produit", done.code === 0 && fs.existsSync(audioFile), done.err);

  // Exactement ce que le gestionnaire assemble : l'entrée noire à la
  // définition demandée, le son, puis les arguments du module.
  const { ext, args } = formats.videoEncodeArgs('mp4', 192, { still: true });
  const output = path.join(box, `resultat${ext}`);
  const res = run([
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=${formats.blackCanvas(720)}:r=2`,
    '-i',
    audioFile,
    ...args,
    '-y',
    output,
  ]);

  check('ffmpeg accepte la ligne de commande', res.code === 0, res.err);
  check(
    '  … et écrit un fichier',
    fs.existsSync(output) && fs.statSync(output).size > 0,
    fs.existsSync(output) ? `${fs.statSync(output).size} octets` : 'absent',
  );

  const info = probe(output);
  const streamList = (info && info.streams) || [];
  const image = streamList.find((s) => s.codec_type === 'video');
  const audio = streamList.find((s) => s.codec_type === 'audio');

  check(
    'le fichier porte bien une image',
    !!image,
    image ? `${image.codec_name} ${image.width}×${image.height}` : 'aucune',
  );
  check("  … et le son d'origine", !!audio, audio ? audio.codec_name : 'aucun');

  // La durée du noir est celle du son, et non l'inverse : c'est `-shortest`
  // qui le garantit, et c'est la seule chose qui empêche un fichier infini.
  const seconds = info && info.format ? parseFloat(info.format.duration) : 0;
  check(
    '  … sur la durée du son, pas au-delà',
    seconds > 2.5 && seconds < 4,
    `${seconds.toFixed(2)} s pour 3 s de son`,
  );

  /*
   * La définition demandée doit se retrouver dans le fichier.
   *
   * C'est tout l'objet du menu « Vidéo », qui restait grisé pour les
   * téléchargements : demander du 480p et recevoir un noir en 720p serait un
   * réglage qui ment. On l'éprouve sur une valeur qui n'est pas le défaut,
   * sans quoi le test passerait même si la hauteur était ignorée.
   */
  const small = path.join(box, `petite${ext}`);
  run([
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=${formats.blackCanvas(480)}:r=2`,
    '-i',
    audioFile,
    ...args,
    '-y',
    small,
  ]);

  const image480 = ((probe(small) || {}).streams || []).find((s) => s.codec_type === 'video');
  check(
    'la définition demandée est celle du fichier écrit',
    !!image480 && image480.width === 854 && image480.height === 480,
    image480 ? `${image480.width}×${image480.height} pour 480p demandé` : 'aucune image',
  );
}

// ───────────────────── Les dimensions du noir ─────────────────────

console.log("\nLa taille de l'image fabriquée\n");

{
  // Chaque entrée du menu, et le 16/9 qui en découle.
  const expected = {
    2160: '3840x2160',
    1440: '2560x1440',
    1080: '1920x1080',
    720: '1280x720',
    480: '854x480',
    360: '640x360',
  };
  for (const [heightKey, expectedSize] of Object.entries(expected)) {
    check(
      `${heightKey}p donne ${expectedSize}`,
      formats.blackCanvas(heightKey) === expectedSize,
      formats.blackCanvas(heightKey),
    );
  }

  // 480p est le cas qui casse une implémentation naïve : sa largeur exacte
  // vaut 853,33, et l'encodage en 4:2:0 refuse une dimension impaire.
  check('  … dont 480p, dont la largeur tombe juste entre deux pixels', formats.blackCanvas(480) === '854x480');

  check(
    'un réglage absent ou absurde retombe sur une valeur qui existe',
    formats.blackCanvas(null) === '1280x720' &&
      formats.blackCanvas('bêtise') === '1280x720' &&
      formats.blackCanvas(12) === '1280x720',
    "une hauteur de douze pixels n'est pas une demande",
  );
}

fs.rmSync(box, { recursive: true, force: true });

// ───────────────────── Ce que la source répond ─────────────────────

console.log("\nCe que la recherche d'image répond\n");

(async () => {
  const local = await videoSource.resolve('C:\\musique\\morceau.mp3');
  check(
    "un chemin local n'a pas d'image à chercher",
    local.audioOnly === true && local.videoUrl === null,
    'les fichiers du disque sont copiés tels quels',
  );

  const empty = await videoSource.resolve('');
  check('une adresse vide non plus', empty.audioOnly === true);

  // ───────────────────── Le manifeste, côté image ─────────────────────

  console.log("\nCe qui n'est pas un flux d'image\n");

  {
    /*
     * Le même piège que pour le son, en plus discret.
     *
     * Les manifestes annoncent le plus haut débit de la liste — 4107 contre
     * 1666 en 720p — si bien qu'un tri au mieux-disant les choisit
     * systématiquement. Leur adresse est signée pour le client qui l'a
     * demandée : ffmpeg s'y voyait refuser l'entrée par un 404, et le
     * téléchargement échouait à toute définition où la source en propose un.
     */
    const image = (o) =>
      Object.assign(
        {
          vcodec: 'avc1.640020',
          acodec: 'none',
          protocol: 'https',
          url: `https://exemple/${o.format_id}`,
          width: 1280,
          height: 720,
        },
        o,
      );

    const entry = {
      formats: [
        image({ format_id: '311', protocol: 'm3u8_native', tbr: 4107.6 }),
        image({ format_id: '612', protocol: 'm3u8_native', tbr: 2149.4 }),
        image({ format_id: '298', tbr: 1666.2 }),
        image({ format_id: '302', tbr: 1081.3 }),
      ],
    };

    const kept = videoSource.videoTracks(entry);
    check(
      'les manifestes sont écartés',
      kept.every((f) => f.protocol === 'https'),
      `${kept.length} sur 4`,
    );
    check(
      "  … alors même qu'ils annoncent le meilleur débit",
      entry.formats[0].tbr > kept[0].tbr,
      `${entry.formats[0].tbr} en manifeste contre ${kept[0].tbr} en direct`,
    );

    // Une définition qui n'existe qu'en manifeste ne doit pas être offerte :
    // la proposer serait promettre un fichier qu'on ne sait pas chercher.
    const manifestOnly = {
      formats: [
        image({ format_id: '701', protocol: 'm3u8_native', width: 3840, height: 2160 }),
        image({ format_id: '298', tbr: 1666.2 }),
      ],
    };
    check(
      "une définition qui n'existe qu'en manifeste n'est pas offerte",
      videoSource.videoTracks(manifestOnly).every((f) => f.height === 720),
      'le menu ne promet que ce qui se télécharge',
    );

    // Un format sans adresse ne mène nulle part, comme pour le son.
    check(
      'un format sans adresse est écarté',
      videoSource.videoTracks({ formats: [image({ format_id: 'x', url: null })] }).length === 0,
    );
  }

  // ───────────────────── Le raccordement ─────────────────────

  console.log('\nCe qui tient les deux bouts\n');

  const HANDLER = fs.readFileSync(
    path.join(ROOT, 'src', 'web', 'websocket', 'handlers', 'downloadHandlers.ts'),
    'utf8',
  );

  check(
    'un conteneur vidéo prend le chemin vidéo',
    /if \(downloadFormats\.isVideo\(container\)\)[\s\S]{0,200}transcodeVideo\(/.test(HANDLER),
    "la résolution audio ne rendrait qu'un flux sonore",
  );

  check(
    'le repli reste dans la famille demandée',
    /isVideo\(wanted\)\s*\n?\s*\?\s*downloadFormats\.DEFAULT_VIDEO_CONTAINER/.test(HANDLER),
    'un MP3 pour une vidéo demandée ne répondrait pas à la question',
  );

  // Sans ces `-map`, ffmpeg prendrait la meilleure piste de chaque type toutes
  // entrées confondues, et pourrait choisir le son muet de la vidéo.
  check('les flux recousus disent lequel donne quoi', /'-map', '0:v:0', '-map', '1:a:0'/.test(HANDLER));

  check(
    'le lancement de ffmpeg est partagé par les deux chemins',
    /function runFfmpeg\(/.test(HANDLER) && (HANDLER.match(/runFfmpeg\(/g) || []).length >= 3,
    "la gestion d'erreur ne se maintient pas en double",
  );

  /*
   * Les octets ne passent plus par une URL tendue à ffmpeg.
   *
   * Une requête continue est bridée par YouTube au débit de lecture : une
   * vidéo de dix minutes mettait dix minutes à se télécharger. Deux stratégies
   * selon le nombre d'entrées distantes, parce que ffmpeg n'a qu'une entrée
   * standard.
   */
  check(
    'une seule entrée distante passe par le tuyau',
    /function pipeRemote\(/.test(HANDLER) &&
      /rangeStream\.chunkedFetch\(url, \{ headers: input\.headers \|\| \{\} \}\)/.test(HANDLER),
    'rien à poser sur le disque quand une entrée suffit',
  );

  check("  … et le téléchargement audio l'emprunte", /const source = pipeRemote\(input\);/.test(HANDLER));

  check(
    '  … la vidéo noire aussi, son seul flux étant le son',
    /const input = pipeRemote\(await preloadManager\.resolveAudioInput\(track, url\)\)/.test(HANDLER),
    'sinon le flux monté par le préchargeur ne serait poussé nulle part',
  );

  check(
    'image et son séparés passent par des fichiers',
    /rangeStream\.fetchToFile\(sourceUrl, tempPath/.test(HANDLER) &&
      /await fetchToTemp\(source\.videoUrl(?: as string)?, 'video', source\.videoHeaders\)/.test(HANDLER),
    "ffmpeg n'a qu'une entrée standard, et il en faudrait deux",
  );

  // Les en-têtes rejoués sont ceux que yt-dlp a présentés pour chaque flux,
  // et non une valeur écrite en dur : celle d'avant se faisait passer pour
  // le robot d'indexation de Google.
  check(
    '  … chacun avec les en-têtes que yt-dlp a employés pour lui',
    /await fetchToTemp\(source\.audioUrl, 'audio', source\.audioHeaders\)/.test(HANDLER) &&
      /headers: picked\.headers/.test(HANDLER) &&
      !/googlebot/.test(HANDLER),
    "l'image, le son recousu, et le son seul au débit choisi",
  );

  check(
    '  … posés là où le fichier final ira',
    /const tempPath = `\$\{partial\}\.\$\{role\}`/.test(HANDLER),
    "le dossier système n'a pas forcément la place d'une vidéo en 2160p",
  );

  check(
    "  … et retirés quoi qu'il arrive",
    /\} finally \{[\s\S]{0,300}fs\.unlinkSync\(tempPath\)/.test(HANDLER),
    "un échec ne doit pas laisser 300 Mo au milieu d'un dossier de musique",
  );

  check(
    'plus aucune reconnexion HTTP ne subsiste',
    !/'-reconnect'/.test(HANDLER),
    "elle ne servait qu'aux URL tendues à ffmpeg, qu'il n'y a plus",
  );

  /*
   * La hauteur sert deux fois : à choisir le flux, et à tailler le noir.
   *
   * Elle voyage désormais avec le débit demandé, les deux étant satisfaits
   * séparément — une définition absente ne doit pas dégrader le son.
   */
  check(
    "la définition demandée guide la recherche d'image",
    /videoSource\.resolve\(url, \{ height, audioKbps/.test(HANDLER),
  );
  check(
    "  … et dimensionne l'image fabriquée",
    /blackCanvas\(height\)/.test(HANDLER) && /color=c=black:s=\$\{canvas\}/.test(HANDLER),
    'une taille fixe ignorerait le menu',
  );

  const APP = clientSource('app');

  /*
   * Le menu « Vidéo » restait grisé pour toute écriture sur le disque, et à
   * raison tant que celle-ci n'écrivait que du son. Il ne l'est plus dès
   * qu'un conteneur vidéo est choisi — sans quoi la définition ne pourrait
   * pas être demandée, et le reste de ce fichier ne servirait à rien.
   */
  check(
    "le menu de définition n'est plus grisé pour un conteneur vidéo",
    /not-applicable', !local && toDisk && !wantsVideo/.test(APP),
  );

  check(
    "  … et la liste des conteneurs vient du menu, pas d'une copie",
    /optgroup\[data-i18n-label="import_group_video"\] option/.test(APP),
    'une copie se désaccorderait du balisage sans prévenir',
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
