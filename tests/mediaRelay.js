/**
 * Vérifie le relais qui fait passer la vidéo par le bot.
 *
 * Le son passait par le bot depuis toujours ; la vidéo, non. `/api/video-info`
 * rendait l'adresse `*.googlevideo.com` que `yt-dlp` venait de résoudre, et la
 * balise <video> allait la chercher elle-même. Ces adresses sont signées pour le
 * client qui les a demandées : résolue depuis la connexion du bot, celle-là ne
 * vaut que pour le bot. L'invité qui la suivait depuis son réseau se faisait
 * brider ou refuser — d'où une vidéo longue à venir, parfois jamais, parfois au
 * troisième rechargement.
 *
 * Ce que ce test tient, et qui ne se lit pas dans un diff :
 *
 *  - **Safari décide en deux octets.** Il commence par réclamer `bytes=0-1` et
 *    abandonne sans un mot si la réponse n'est pas un 206 portant la taille
 *    totale. C'est le navigateur de l'invité qui a signalé le problème : le
 *    relais qui le corrige ne doit pas échouer sur lui.
 *
 *  - **L'amont est repris par tranches.** YouTube bride une requête continue au
 *    débit de lecture. Relayer une plage ouverte — la forme que tout navigateur
 *    envoie d'abord — en une seule requête vers la source rendrait le relais
 *    plus lent que le lien direct qu'il remplace.
 *
 *  - **Les en-têtes de la source sont rejoués.** La source peut exiger au
 *    moment de servir ceux que `yt-dlp` a présentés en résolvant, et un
 *    navigateur enverra toujours les siens.
 *
 *  - **Le client qui s'en va coupe l'amont.** Sinon, changer de piste laisserait
 *    la boucle de tranches tirer des dizaines de mégaoctets dans le vide.
 *
 *  - **Une source qui ignore les plages reste servie.** Elle répond 200 et
 *    envoie tout ; c'est au relais d'y tailler ce qui a été demandé, et non au
 *    client de recevoir le fichier entier à la place de deux octets.
 *
 * Tout se passe contre deux serveurs locaux — l'un joue la source, l'autre le
 * bot : aucune dépendance au réseau, et les coupures sont provoquées pour de
 * vrai plutôt que simulées.
 */
const http = require('http');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const { parseRange, probeRemote, relayRemote } = require(path.join(ROOT, 'src', 'web', 'mediaRelay.ts'));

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

/** Un corps reconnaissable : tout décalage d'un octet se voit. */
const BODY = crypto.randomBytes(300 * 1024);
const digest = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * La source distante : elle honore les plages, comme googlevideo.
 *
 * @param {object} [options]
 * @param {string} [options.requiredHeader] - En-tête sans lequel elle refuse de servir.
 * @param {number} [options.delayMs] - Millisecondes avant de répondre.
 * @param {boolean} [options.ignoreRanges] - Répond 200 et envoie tout.
 */
function source({ requiredHeader = null, delayMs = 0, ignoreRanges = false } = {}) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    requests.push({ range: req.headers.range || null, headers: req.headers });

    if (requiredHeader && !req.headers[requiredHeader.toLowerCase()]) {
      res.writeHead(403);
      return res.end();
    }
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));

    if (ignoreRanges) {
      res.writeHead(200, { 'content-length': BODY.length, 'content-type': 'video/mp4' });
      return res.end(BODY);
    }

    const rangeMatch = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (!rangeMatch) {
      res.writeHead(200, { 'content-length': BODY.length, 'content-type': 'video/mp4' });
      return res.end(BODY);
    }

    const startByte = Number(rangeMatch[1]);
    const endByte = Math.min(rangeMatch[2] ? Number(rangeMatch[2]) : BODY.length - 1, BODY.length - 1);
    if (startByte >= BODY.length) {
      res.writeHead(416, { 'content-range': `bytes */${BODY.length}` });
      return res.end();
    }
    res.writeHead(206, {
      'content-range': `bytes ${startByte}-${endByte}/${BODY.length}`,
      'content-length': endByte - startByte + 1,
      'content-type': 'video/mp4',
    });
    res.end(BODY.subarray(startByte, endByte + 1));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}/v.mp4`,
        requests,
        close: () => new Promise((ok) => server.close(ok)),
      }),
    );
  });
}

/** Le bot : il ne fait que relayer ce que la source lui donne. */
function startRelay(upstream, options = {}) {
  const server = http.createServer((req, res) => {
    relayRemote(
      req,
      res,
      Object.assign(
        {
          url: upstream.url,
          size: BODY.length,
          contentType: 'video/mp4',
          chunkBytes: 64 * 1024,
        },
        options,
      ),
    );
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve({
        port: server.address().port,
        close: () => new Promise((ok) => server.close(ok)),
      }),
    );
  });
}

/**
 * Une requête au relais, corps compris.
 *
 * @returns {Promise<{ status: number, headers: object, body: Buffer }>}
 */
function fetchRelay(port, { range = null, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/v.mp4',
        method,
        headers: range ? { Range: range } : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

(async () => {
  console.log('\n=== La vidéo passe par le bot ===\n');

  // ───────────────── Ce que Safari exige ─────────────────

  console.log('Les deux octets par lesquels Safari commence\n');

  {
    const upstream = await source();
    const bot = await startRelay(upstream);
    const r = await fetchRelay(bot.port, { range: 'bytes=0-1' });
    await bot.close();
    await upstream.close();

    check('la sonde de Safari reçoit un 206', r.status === 206, `HTTP ${r.status}`);
    check(
      '  … qui dit la taille totale',
      r.headers['content-range'] === `bytes 0-1/${BODY.length}`,
      r.headers['content-range'] || '(aucun)',
    );
    check('  … et exactement deux octets', r.body.length === 2, `${r.body.length} octet(s)`);
    check('  … qui sont les bons', r.body.equals(BODY.subarray(0, 2)));
    check(
      'le relais annonce savoir découper',
      r.headers['accept-ranges'] === 'bytes',
      r.headers['accept-ranges'] || '(aucun)',
    );
  }

  // ───────────────── Les formes de plage ─────────────────

  console.log('\nLes plages, dans toutes leurs formes\n');

  {
    const upstream = await source();
    const bot = await startRelay(upstream);

    const whole = await fetchRelay(bot.port);
    check('sans plage, le fichier entier en 200', whole.status === 200, `HTTP ${whole.status}`);
    check('  … octet pour octet', digest(whole.body) === digest(BODY), `${whole.body.length} sur ${BODY.length}`);
    check('  … et la longueur annoncée est la sienne', Number(whole.headers['content-length']) === BODY.length);
    check("  … sans Content-Range, qui n'aurait pas de sens ici", !whole.headers['content-range']);

    const openEnded = await fetchRelay(bot.port, { range: 'bytes=200000-' });
    check(
      "une plage ouverte va jusqu'au bout",
      openEnded.status === 206 && openEnded.body.equals(BODY.subarray(200000)),
      `${openEnded.body.length} octets depuis 200000`,
    );
    check(
      '  … et le dit',
      openEnded.headers['content-range'] === `bytes 200000-${BODY.length - 1}/${BODY.length}`,
      openEnded.headers['content-range'] || '(aucun)',
    );

    const bounded = await fetchRelay(bot.port, { range: 'bytes=1000-1999' });
    check(
      'une plage bornée rend exactement ses octets',
      bounded.body.equals(BODY.subarray(1000, 2000)),
      `${bounded.body.length} octets`,
    );

    const suffix = await fetchRelay(bot.port, { range: 'bytes=-500' });
    check(
      'la forme suffixe rend les derniers octets',
      suffix.body.equals(BODY.subarray(BODY.length - 500)),
      `${suffix.body.length} octets`,
    );

    const outOfRange = await fetchRelay(bot.port, { range: `bytes=${BODY.length + 10}-` });
    check('une plage hors du fichier est refusée', outOfRange.status === 416, `HTTP ${outOfRange.status}`);
    check(
      '  … en disant où sont les bornes',
      outOfRange.headers['content-range'] === `bytes */${BODY.length}`,
      outOfRange.headers['content-range'] || '(aucun)',
    );

    const unreadable = await fetchRelay(bot.port, { range: 'bytes=abc-def' });
    check(
      'une plage illisible est ignorée, pas refusée',
      unreadable.status === 200,
      "le navigateur reçoit le tout, ce qu'il sait toujours lire",
    );

    await bot.close();
    await upstream.close();
  }

  {
    const upstream = await source();
    const bot = await startRelay(upstream);
    const r = await fetchRelay(bot.port, { range: 'bytes=0-1', method: 'HEAD' });
    const upstreamRequests = upstream.requests.length;
    await bot.close();
    await upstream.close();

    check('un HEAD reçoit les en-têtes', r.status === 206 && r.headers['content-range'] === `bytes 0-1/${BODY.length}`);
    check('  … sans corps', r.body.length === 0);
    check('  … et sans déranger la source', upstreamRequests === 0, `${upstreamRequests} requête(s) en amont`);
  }

  // ───────────────── Ce qui déjoue le bridage ─────────────────

  console.log("\nL'amont est repris par tranches\n");

  {
    const upstream = await source();
    const bot = await startRelay(upstream);
    const r = await fetchRelay(bot.port, { range: 'bytes=0-' });
    await bot.close();
    await upstream.close();

    check(
      "l'aval ne voit qu'une réponse continue",
      r.status === 206 && digest(r.body) === digest(BODY),
      `${r.body.length} octets sur ${BODY.length}`,
    );
    check(
      "  … mais l'amont a été demandé par morceaux",
      upstream.requests.length >= 4,
      `${upstream.requests.length} requêtes de 64 Ko`,
    );
    check(
      '  … chacune bornée des deux côtés',
      upstream.requests.every((d) => /^bytes=\d+-\d+$/.test(d.range || '')),
      'une plage ouverte en amont retomberait dans le bridage',
    );

    const starts = upstream.requests.map((d) => Number(/bytes=(\d+)/.exec(d.range)[1]));
    check(
      "  … et elles s'enchaînent sans trou ni recouvrement",
      starts.every((d, i) => (i === 0 ? d === 0 : d === starts[i - 1] + 64 * 1024)),
      starts.slice(0, 4).join(', ') + '…',
    );
  }

  {
    const upstream = await source({ requiredHeader: 'user-agent' });
    const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/148.0.0.0';
    const bot = await startRelay(upstream, { headers: { 'User-Agent': UA } });
    const r = await fetchRelay(bot.port, { range: 'bytes=0-99' });
    await bot.close();
    await upstream.close();

    check(
      'les en-têtes que la source exige sont rejoués',
      r.status === 206 && r.body.equals(BODY.subarray(0, 100)),
      'la source peut exiger ceux que yt-dlp a présentés en résolvant',
    );
    check(
      '  … tels que le relais les porte',
      upstream.requests[0].headers['user-agent'] === UA,
      upstream.requests[0].headers['user-agent'] || '(aucun)',
    );
  }

  // ───────────────── Quand le client s'en va ─────────────────

  console.log("\nLe client qui part coupe l'amont\n");

  {
    const upstream = await source({ delayMs: 60 });
    const bot = await startRelay(upstream);

    const req = http.request({
      host: '127.0.0.1',
      port: bot.port,
      path: '/v.mp4',
      headers: { Range: 'bytes=0-' },
    });
    req.on('error', () => {});
    req.end();

    await new Promise((r) => setTimeout(r, 200));
    const before = upstream.requests.length;
    req.destroy();
    await new Promise((r) => setTimeout(r, 400));
    const after = upstream.requests.length;

    await bot.close();
    await upstream.close();

    check('la source était bien sollicitée', before >= 1, `${before} requête(s)`);
    check(
      '  … et plus rien ne part après le départ du client',
      after <= before + 1,
      `${before} avant, ${after} après — sinon des mégaoctets tirés dans le vide`,
    );
  }

  // ───────────────── Sonder la source ─────────────────

  console.log("\nCe qu'un seul octet apprend de la source\n");

  {
    const upstream = await source();
    const probe = await probeRemote(upstream.url);
    const firstRequest = upstream.requests[0];
    await upstream.close();

    check('le sondage rend la taille totale', probe.size === BODY.length, `${probe.size} octets`);
    check('  … et le type, que la balise <video> réclame', probe.contentType === 'video/mp4', probe.contentType);
    check('  … en notant que la source sait découper', probe.ranges === true);
    check("  … pour le prix d'un octet", firstRequest.range === 'bytes=0-0', firstRequest.range);
  }

  {
    const upstream = await source({ ignoreRanges: true });
    const probe = await probeRemote(upstream.url);

    check('une source qui ignore les plages est reconnue', probe.ranges === false);
    check('  … et sa taille lue sur la longueur annoncée', probe.size === BODY.length, `${probe.size} octets`);

    const bot = await startRelay(upstream);
    const r = await fetchRelay(bot.port, { range: 'bytes=1000-1999' });
    await bot.close();
    await upstream.close();

    check(
      '  … et le relais y taille tout de même la plage demandée',
      r.status === 206 && r.body.equals(BODY.subarray(1000, 2000)),
      `${r.body.length} octets, sans quoi le client recevrait le fichier entier`,
    );
  }

  // ───────────────── La lecture des plages ─────────────────

  console.log("\nLa lecture d'un en-tête Range\n");

  {
    check(
      'une plage bornée se lit',
      JSON.stringify(parseRange('bytes=10-20', 100)) === JSON.stringify({ start: 10, end: 20 }),
    );
    check(
      "une plage ouverte va jusqu'à la fin",
      JSON.stringify(parseRange('bytes=10-', 100)) === JSON.stringify({ start: 10, end: 99 }),
    );
    check(
      'une fin au-delà du fichier est ramenée à la dernière position',
      JSON.stringify(parseRange('bytes=10-500', 100)) === JSON.stringify({ start: 10, end: 99 }),
    );
    check(
      'la forme suffixe compte depuis la fin',
      JSON.stringify(parseRange('bytes=-30', 100)) === JSON.stringify({ start: 70, end: 99 }),
    );
    check(
      'un suffixe plus long que le fichier part de zéro',
      JSON.stringify(parseRange('bytes=-500', 100)) === JSON.stringify({ start: 0, end: 99 }),
    );
    check('un début hors du fichier est hors bornes', parseRange('bytes=100-', 100).invalid === true);
    check('un début après la fin est hors bornes', parseRange('bytes=50-10', 100).invalid === true);
    check('une plage absente ne dit rien', parseRange(undefined, 100) === null);
    check('une plage illisible ne dit rien non plus', parseRange('bytes=a-b', 100) === null);
    check(
      'les plages multiples ne sont pas servies',
      parseRange('bytes=0-10,20-30', 100) === null,
      'une réponse multipart ne sert à aucun lecteur vidéo',
    );
  }

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
