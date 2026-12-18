/**
 * Le calcul audio du bot : mixage et encodage Opus, trame par trame.
 *
 * C'est le seul endroit du bot où un calcul lourd et continu pourrait
 * justifier du Rust (règle du 21/11 : Rust réservé aux points critiques à
 * besoin de calcul identifié). En diffusion commune, chaque serveur produit une
 * trame de 20 ms : le bus additionne les sources (MixBus, en JavaScript), puis
 * @discordjs/voice l'encode en Opus (prism-media, qui charge opusscript, du
 * libopus compilé en WebAssembly).
 *
 * Le test mesure les deux, et compare l'encodeur actuel à mediaplex, encodeur
 * natif écrit en Rust et déjà installé (dépendance de discord-player) : si
 * le Rust apportait quelque chose ici, c'est là qu'on le verrait.
 *
 * Usage : node tests/perf/audio.js [--runs 2000]
 */
const path = require('path');
const { createRequire } = require('module');
const { ROOT, summarize, Report, parseArgs } = require('./lib');
const budgets = require('./budgets');
const { performance } = require('perf_hooks');

const requireFromRoot = createRequire(path.join(ROOT, 'package.json'));
const MixBus = require(path.join(ROOT, 'src', 'audio', 'mix', 'MixBus')).default;
const { BYTES_PER_FRAME, VALUES_PER_FRAME, SAMPLES_PER_FRAME, FRAME_DURATION_MS } = require(
  path.join(ROOT, 'src', 'audio', 'mix', 'format'),
);

/** Une trame de musique plausible : sinusoïdes et bruit, pas du silence (qu'Opus encode trop vite). */
function musicFrame(seed) {
  const buf = Buffer.alloc(BYTES_PER_FRAME);
  for (let i = 0; i < VALUES_PER_FRAME; i++) {
    const t = (i >> 1) + seed * SAMPLES_PER_FRAME;
    const v = Math.sin(t / 7) * 6000 + Math.sin(t / 31) * 4000 + (Math.random() - 0.5) * 3000;
    buf.writeInt16LE(Math.round(v), i * 2);
  }
  return buf;
}

/** Microsecondes par trame, médiane de plusieurs lots. */
function perFrameUs(fn, frames, batches = 7) {
  for (let i = 0; i < 200; i++) fn(frames[i % frames.length]);
  const per = [];
  const n = Math.max(50, Math.floor(frames.length / 2));
  for (let b = 0; b < batches; b++) {
    const t = performance.now();
    for (let i = 0; i < n; i++) fn(frames[i % frames.length]);
    per.push(((performance.now() - t) * 1000) / n);
  }
  return summarize(per).median;
}

const corePercent = (us) => (us / (FRAME_DURATION_MS * 1000)) * 100;

async function main() {
  const args = parseArgs();
  const runs = Number(args.runs) || 2000;
  const report = new Report('Calcul audio (par serveur en diffusion commune)');
  const frames = Array.from({ length: 64 }, (_, i) => musicFrame(i));

  // Mixage : deux sources en fondu enchaîné, gain maître en rampe (le cas le plus cher).
  const bus = new MixBus();
  const mixUs = perFrameUs(
    (f) =>
      bus._sum(
        [
          { pcm: f, startGain: 1, endGain: 0.5 },
          { pcm: frames[3], startGain: 0, endGain: 0.5 },
        ],
        0.8,
        0.9,
      ),
    Array.from({ length: runs }, (_, i) => frames[i % frames.length]),
  );
  report.add('mixage de 2 sources (fondu)', mixUs, { unit: 'µs/trame', digits: 1 });

  let encodeUs = NaN;
  try {
    // Le même chemin que @discordjs/voice : prism-media choisit l'encodeur.
    const prism = requireFromRoot('prism-media');
    const encoder = new prism.opus.Encoder({ rate: 48000, channels: 2, frameSize: 960 });
    encodeUs = perFrameUs((f) => encoder._encode(f), frames);
    report.add(`encodage Opus actuel (${encoderName(prism)})`, encodeUs, { unit: 'µs/trame', digits: 1 });
  } catch (err) {
    report.skip('encodage Opus actuel', err.message);
  }

  try {
    const mediaplex = requireFromRoot('mediaplex');
    const native = new mediaplex.OpusEncoder(48000, 2);
    const nativeUs = perFrameUs((f) => native.encode(f), frames);
    report.add('encodage Opus natif en Rust (mediaplex), pour comparer', nativeUs, {
      unit: 'µs/trame',
      digits: 1,
      detail: Number.isFinite(encodeUs) ? `gain possible : ${(encodeUs - nativeUs).toFixed(0)} µs/trame` : '',
    });
  } catch (err) {
    report.skip('encodage Opus natif (mediaplex)', err.message);
  }

  const total = mixUs + (Number.isFinite(encodeUs) ? encodeUs : 0);
  report.add('part d’un cœur, par serveur', corePercent(total), {
    unit: '%',
    digits: 2,
    budget: budgets.audio.corePercentPerGuild,
    detail: 'une trame toutes les 20 ms',
  });
  report.print();
  return report;
}

function encoderName(prism) {
  try {
    for (const name of ['@discordjs/opus', 'node-opus', 'opusscript']) {
      try {
        requireFromRoot.resolve(name);
        return name;
      } catch (e) {}
    }
  } catch (e) {}
  return prism ? 'inconnu' : '?';
}

if (require.main === module) {
  main().then((r) => process.exit(r.over ? 1 : 0));
}

module.exports = { main };
