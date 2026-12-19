/**
 * Vérifie quelle piste sonore est retenue quand la source en porte plusieurs.
 *
 * YouTube ajoute désormais des doublages automatiques : une vidéo française
 * arrive avec une piste anglaise, une vidéo anglaise avec vingt pistes dont
 * l'arabe, le tamoul et le néerlandais. Toutes sont annoncées avec le même
 * sérieux, et rien dans leur ordre ne distingue l'originale.
 *
 * Le préchargement prenait la première de la liste. Trois choses s'y jouaient,
 * dont aucune ne se voit à la relecture.
 *
 *  - **L'ordre de yt-dlp va du pire au meilleur**, et place les variantes HLS
 *    en tête. La première n'était donc pas un flux mais un manifeste `.m3u8`,
 *    dont l'adresse est signée pour le client qui l'a demandée : ffmpeg s'y
 *    présentait avec l'en-tête du bot et se prenait un 404. L'adresse avait
 *    bien été « extraite » — le journal l'annonçait en succès — et zéro octet
 *    était écrit.
 *
 *  - **Le débit ne désigne pas l'originale.** Sur une vidéo anglaise, le
 *    doublage indonésien sort à 124 kbps quand l'original tient à 110. Trier au
 *    meilleur débit revient à tirer une langue au hasard, et le tirage ne se
 *    découvre qu'à l'écoute.
 *
 *  - **La marque existe, mais seulement parfois.** `language_preference` vaut
 *    10 sur la piste d'origine et −1 sur les doublages. L'immense majorité des
 *    vidéos n'a qu'une piste et ne porte aucune de ces marques : filtrer dessus
 *    sans repli ne laisserait rien du tout.
 *
 * Les extraits reproduisent la forme réelle des réponses de yt-dlp, relevées
 * sur les deux vidéos qui ont fait apparaître le défaut.
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..');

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

/* ═══════════════════════ Les extraits ═══════════════════════ */

/** Un format sonore, tel que yt-dlp le décrit. */
const audioFormat = (o) =>
  Object.assign(
    {
      acodec: 'mp4a.40.2',
      vcodec: 'none',
      protocol: 'https',
      url: `https://exemple/${o.format_id}`,
    },
    o,
  );

/**
 * Une vidéo française doublée en anglais, comme celle du signalement.
 *
 * L'ordre est celui de yt-dlp : manifestes d'abord, puis les flux directs du
 * plus petit débit au plus grand. Le premier de la liste est donc le pire choix
 * possible sur les deux plans à la fois.
 */
const DUBBED = {
  id: '9q9NJvRDzzM',
  language: 'fr-FR',
  formats: [
    audioFormat({ format_id: '233-0', protocol: 'm3u8_native', abr: null, language: 'en-US' }),
    audioFormat({ format_id: '233-1', protocol: 'm3u8_native', abr: null, language: 'fr-FR', language_preference: 10 }),
    audioFormat({ format_id: '139-0', abr: 48.787, language: 'en-US', language_preference: -1 }),
    audioFormat({ format_id: '139-1', abr: 48.79, language: 'fr-FR', language_preference: 10 }),
    audioFormat({ format_id: '140-0', abr: 129.475, language: 'en-US', language_preference: -1 }),
    audioFormat({ format_id: '140-1', abr: 129.477, language: 'fr-FR', language_preference: 10 }),
  ],
};

/**
 * Une vidéo anglaise doublée, où le doublage sort *au-dessus* de l'original.
 *
 * C'est le cas qui condamne le tri par débit : 124 kbps en indonésien contre
 * 110 en anglais d'origine. Un choix au mieux-disant prendrait l'indonésien.
 */
const DUBBED_BETTER = {
  id: 'jS0nFxAHkBU',
  language: 'en-US',
  formats: [
    audioFormat({ format_id: '233-0', protocol: 'm3u8_native', abr: null, language: 'ar' }),
    audioFormat({ format_id: '251-19', abr: 124.615, language: 'id', language_preference: -1 }),
    audioFormat({ format_id: '251-20', abr: 110.418, language: 'en-US', language_preference: 10 }),
  ],
};

/** Le cas ordinaire : une seule piste, aucune marque de langue. */
const SIMPLE = {
  id: 'ordinaire',
  language: null,
  formats: [
    audioFormat({ format_id: '233', protocol: 'm3u8_native', abr: null }),
    audioFormat({ format_id: '139', abr: 49.2 }),
    audioFormat({ format_id: '140', abr: 129.5 }),
  ],
};

/* ═══════════════════════ Le module ═══════════════════════ */

const videoSource = require(path.join(ROOT, 'src', 'audio', 'videoSource.ts'));

console.log('\n=== La piste sonore retenue ===\n');

// ───────────────────── Le manifeste ─────────────────────

console.log("Ce qui n'est pas un flux\n");

{
  const chosen = videoSource.bestAudio(DUBBED);
  check(
    "un manifeste HLS n'est jamais retenu",
    chosen.protocol === 'https',
    `${chosen.format_id} en ${chosen.protocol}`,
  );
  check(
    '  … même placé en tête de liste',
    DUBBED.formats[0].protocol === 'm3u8_native' && chosen.format_id !== '233-0',
    'yt-dlp ordonne du pire au meilleur',
  );

  // Ce n'est pas une question de goût : l'adresse d'un manifeste est signée
  // pour le client qui l'a demandée, et ffmpeg s'y voit refuser l'entrée.
  const allTracks = videoSource.audioTracks(DUBBED);
  check(
    'aucun manifeste ne survit au filtre',
    allTracks.every((f) => f.protocol === 'https' || f.protocol === 'http'),
    "404 à l'ouverture, et zéro octet écrit",
  );
}

// ───────────────────── La langue ─────────────────────

console.log("\nLa langue d'origine, toujours\n");

{
  const chosen = videoSource.bestAudio(DUBBED);
  check("la piste d'origine est retenue", chosen.format_id === '140-1', `${chosen.language} — ${chosen.abr} kbps`);
  check('  … et non le doublage', chosen.language === 'fr-FR');

  // Les deux sont à 129 kbps : un départage au débit aurait pu tomber juste
  // par accident. Le cas suivant l'empêche.
  const better = videoSource.bestAudio(DUBBED_BETTER);
  check(
    'un doublage mieux servi ne passe pas devant',
    better.format_id === '251-20',
    `${better.language} — ${better.abr} kbps`,
  );
  check(
    "  … alors même qu'il sonne plus haut",
    DUBBED_BETTER.formats[1].abr > better.abr,
    `${DUBBED_BETTER.formats[1].abr} kbps en indonésien contre ${better.abr}`,
  );
}

{
  // La marque directe : `language_preference` vaut 10 sur l'originale.
  const kept = videoSource.originalLanguage(DUBBED.formats, DUBBED);
  check(
    "la marque de yt-dlp désigne l'originale",
    kept.every((f) => f.language === 'fr-FR'),
    `${kept.length} formats gardés`,
  );

  // Sans marque, la langue déclarée de la vidéo tranche.
  const unflagged = {
    language: 'fr-FR',
    formats: [
      audioFormat({ format_id: 'a', abr: 130, language: 'en-US' }),
      audioFormat({ format_id: 'b', abr: 120, language: 'fr-FR' }),
    ],
  };
  check(
    'à défaut, la langue déclarée de la vidéo tranche',
    videoSource.bestAudio(unflagged).format_id === 'b',
    'et non le mieux servi',
  );

  // Et si rien ne dit rien, tout reste : filtrer sur une marque absente ne
  // laisserait aucune piste, donc aucun son.
  const returned = videoSource.originalLanguage(SIMPLE.formats, SIMPLE);
  check(
    'une source muette sur la langue garde tous ses formats',
    returned.length === SIMPLE.formats.length,
    "l'immense majorité des vidéos n'a qu'une piste",
  );
  check("  … et c'est alors le meilleur débit qui gagne", videoSource.bestAudio(SIMPLE).format_id === '140');
}

// ───────────────────── Ce qui est utilisable ─────────────────────

console.log("\nCe qu'on peut réellement lire\n");

{
  // Un format sans adresse ne mène nulle part.
  const lopsided = {
    language: null,
    formats: [audioFormat({ format_id: 'sans-url', abr: 320, url: null }), audioFormat({ format_id: 'bon', abr: 128 })],
  };
  check(
    'un format sans adresse est écarté',
    videoSource.bestAudio(lopsided).format_id === 'bon',
    "même s'il annonce le meilleur débit",
  );

  // Le son seul plutôt qu'un format complet : descendre l'image avec lui
  // coûterait la bande passante d'une vidéo pour n'encoder que du son.
  const mixed = {
    language: null,
    formats: [
      audioFormat({ format_id: 'complet', abr: 192, vcodec: 'avc1.4d401f' }),
      audioFormat({ format_id: 'seul', abr: 128 }),
    ],
  };
  check(
    'le son seul passe avant un format complet',
    videoSource.bestAudio(mixed).format_id === 'seul',
    "sinon on descend une vidéo entière pour n'en garder que le son",
  );

  // Mais un format complet vaut mieux que rien.
  const completeOnly = {
    language: null,
    formats: [audioFormat({ format_id: 'complet', abr: 192, vcodec: 'avc1.4d401f' })],
  };
  check('  … mais un format complet reste un repli', videoSource.bestAudio(completeOnly).format_id === 'complet');

  check(
    'une source sans aucun son ne rend rien',
    videoSource.bestAudio({ formats: [] }) === null && videoSource.bestAudio(null) === null,
    "plutôt qu'un pis-aller que l'appelant croirait bon",
  );

  // Une source qui ne porte que des manifestes : rien d'utilisable, et il
  // vaut mieux le dire que rendre une adresse qui échouera à l'ouverture.
  const manifestsOnly = {
    language: null,
    formats: [audioFormat({ format_id: '233', protocol: 'm3u8_native', abr: null })],
  };
  check("  … pas plus qu'une source qui n'offre que des manifestes", videoSource.bestAudio(manifestsOnly) === null);
}

// ───────────────────── Les mêmes règles partout ─────────────────────

console.log('\nLes trois chemins qui choisissent un son\n');

{
  /*
   * Le préchargement, le téléchargement audio et le téléchargement vidéo
   * choisissent chacun une piste sonore. Trois règles séparées finiraient par
   * diverger — et c'est déjà arrivé : le téléchargement filtrait sur le débit
   * annoncé, ce qui écartait les manifestes par accident, tandis que le
   * préchargement, lui, tombait dedans.
   */
  const SRC = fs.readFileSync(path.join(ROOT, 'src', 'audio', 'videoSource.ts'), 'utf8');
  const PRELOAD = fs.readFileSync(path.join(ROOT, 'src', 'audio', 'PreloadManager.ts'), 'utf8');

  check(
    'le préchargement délègue le choix',
    /require\('\.\/videoSource'\)(?: as typeof import\('\.\/videoSource'\)\))?\.bestAudio\(entry\)/.test(PRELOAD),
  );
  check(
    '  … et ne prend plus le premier venu',
    !/audioFormats\.find\(f => f\.vcodec === 'none'\)/.test(PRELOAD),
    'yt-dlp met le pire en tête',
  );

  check('le téléchargement audio passe par le même filtre', /const audios = audioTracks\(entry\);/.test(SRC));
  check(
    '  … le téléchargement vidéo aussi',
    (SRC.match(/audioTracks\(entry\)/g) || []).length >= 3,
    "recoudre une image avec un doublage passerait inaperçu jusqu'à la lecture",
  );

  /*
   * Le menu doit promettre ce que le téléchargement ira chercher. S'il
   * annonçait le débit du doublage le mieux servi, l'utilisateur choisirait
   * une qualité que le fichier obtenu n'aurait pas.
   */
  check("l'inventaire annonce le débit de la piste d'origine", /const bitrates = audioTracks\(entry\)/.test(SRC));
}

{
  /*
   * Le repli ne doit pas emporter ce qui marchait.
   *
   * Il se déclenche dès que `ffmpegInput` est vide — y compris quand
   * l'extracteur a fourni un flux parfaitement lisible. En écrivant
   * `inputStream = null` sans avoir rien trouvé de mieux, on repartait les
   * mains vides d'une piste qui s'entendait très bien.
   */
  const PRELOAD = fs.readFileSync(path.join(ROOT, 'src', 'audio', 'PreloadManager.ts'), 'utf8');
  const block = PRELOAD.slice(PRELOAD.indexOf('bestAudio(entry)'), PRELOAD.indexOf('} catch (ytdlErr)'));

  // yt-dlp ne rend rien quand il ne trouve rien ; le flux de l'extracteur
  // n'est refermé que si yt-dlp a rendu quelque chose. Voir aussi le test de
  // comportement dans tests/youtubeNetwork.js.
  const resolver = PRELOAD.slice(
    PRELOAD.indexOf('async resolveAudioInput('),
    PRELOAD.indexOf('async _inputFromExtractor('),
  );
  check(
    "le flux de l'extracteur n'est lâché que pour mieux",
    /if \(!chosen \|\| !chosen\.url\) return null;/.test(block) &&
      /if \(direct\) \{[\s\S]*?stale\.destroy\(\)[\s\S]*?return direct;/.test(resolver),
    "l'abandonner sans rien en échange laissait une piste muette",
  );
  check(
    '  … et le journal dit ce qui a été retenu',
    /chosen\.format_id/.test(block) && /languageLabel/.test(block),
    'un « succès » qui ne nomme rien a masqué ce défaut pendant tout ce temps',
  );
}

// ───────────────────── De bout en bout ─────────────────────

console.log('\nCe que le téléchargement rend, sans réseau\n');

{
  /*
   * `resolveAudio` interroge la source ; on lui substitue la réponse relevée
   * sur la vidéo du signalement. C'est le seul moyen d'éprouver le chemin
   * complet — filtre, choix de langue et descente de débit — sans dépendre de
   * YouTube ni du réseau.
   */
  const ytdlPath = require.resolve('youtube-dl-exec');
  const fakeModule = new Module(ytdlPath);
  fakeModule.filename = ytdlPath;
  fakeModule.loaded = true;
  fakeModule.exports = async () => DUBBED;
  require.cache[ytdlPath] = fakeModule;

  (async () => {
    const picked = await videoSource.resolveAudio('https://youtube.com/watch?v=9q9NJvRDzzM', 128);
    check(
      "un téléchargement à 128 kbps prend l'original",
      picked && picked.url === 'https://exemple/140-1',
      picked ? `${picked.url} à ${picked.kbps} kbps` : 'rien',
    );

    // 320 n'existe pas : on descend sur ce que la source porte vraiment,
    // et sans changer de langue en chemin.
    const high = await videoSource.resolveAudio('https://youtube.com/watch?v=9q9NJvRDzzM', 320);
    check(
      '  … et une demande trop haute descend sans changer de langue',
      high && high.url === 'https://exemple/140-1',
      high ? `${high.url} à ${high.kbps} kbps` : 'rien',
    );

    delete require.cache[ytdlPath];

    console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
    process.exit(failed > 0 ? 1 : 0);
  })();
}
