/**
 * rangeStream — Télécharger en tranches, parce qu'un flux continu est bridé.
 *
 * ## Le problème
 *
 * Un préchargement mettait douze minutes pour un fichier de vingt-cinq. Le
 * journal montrait ffmpeg écrire environ 32 Ko/s, soit à peine deux fois le
 * temps réel, là où un transcodage MP3 tourne à cent fois.
 *
 * Ce n'était ni le disque, ni le processeur, ni le codec. La même adresse,
 * demandée par tranches, se sert à 38 Mo/s :
 *
 * ```
 *   GET simple, sans en-tête Range   →     32 754 o/s
 *   la même URL par tranches de 4 Mo → 38 000 000 o/s
 * ```
 *
 * YouTube bride un téléchargement progressif continu au débit de lecture. Ce
 * n'est pas une panne : c'est ce qu'il faut pour qu'un navigateur qui lit une
 * vidéo ne tire pas cent fois plus vite qu'il ne consomme. Mais nous ne lisons
 * pas, nous archivons — et ffmpeg, qui ouvre une seule requête et la garde
 * ouverte du début à la fin, tombe pile dans ce cas.
 *
 * ## Ce que ce module fait
 *
 * Il redemande la même adresse morceau par morceau, avec un en-tête `Range`,
 * et recoud les réponses en un flux unique. Chaque requête est courte, aucune
 * ne reste ouverte assez longtemps pour être bridée, et ffmpeg reçoit le tout
 * sur son entrée standard sans savoir d'où cela vient.
 *
 * ## Pourquoi pas simplement un fichier temporaire
 *
 * Parce que le flux permet de commencer à encoder avant la fin du
 * téléchargement, et surtout parce que le pipeline en place sait déjà recevoir
 * un flux : `resolveAudioInput` rend depuis toujours « une URL ou un flux ». Il
 * n'y a rien à réorganiser, et rien à nettoyer après coup.
 *
 * ## Ce qui est perdu, et pourquoi ce n'est pas grave
 *
 * Sur une URL, ffmpeg peut sauter au milieu du fichier sans en télécharger le
 * début — ce dont la reprise d'un encodage interrompu tirait parti. Sur une
 * entrée standard, il doit lire et jeter. Mais lire et jeter vingt-cinq mégas à
 * 38 Mo/s prend moins d'une seconde, contre les douze minutes que coûtait le
 * bridage : le compte est vite fait.
 *
 * ## Un serveur qui ne sait pas découper
 *
 * Il répond 200 au lieu de 206 et envoie tout. C'est parfaitement valide, et le
 * module s'en accommode : il verse cette réponse-là et s'arrête. Aucun appelant
 * n'a donc à savoir si la source gère les plages.
 */

import http from 'http';
import https from 'https';
import { PassThrough } from 'stream';
import { familyFor } from '../utils/youtubeNetwork';

/**
 * Taille d'une tranche.
 *
 * Quatre mégas tiennent en mémoire sans y penser, et représentent une requête
 * d'un dixième de seconde : assez court pour passer sous le bridage, assez long
 * pour que le coût d'établissement de la connexion se noie dedans.
 */
const CHUNK_BYTES = 4 * 1024 * 1024;

/** Redirections suivies avant d'abandonner. */
const MAX_REDIRECTS = 5;

/** Reprises d'une tranche qui a échoué, avant de renoncer au flux entier. */
const RETRIES = 2;

/** Au-delà, la source ne répond plus : mieux vaut le dire que rester pendu. */
const TIMEOUT_MS = 30 * 1000;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Une requête GET, redirections suivies.
 */
function request(url: string, headers: Record<string, string>): Promise<import('http').IncomingMessage> {
  return new Promise((resolve, reject) => {
    let redirectsLeft = MAX_REDIRECTS;

    const follow = (target: string) => {
      const module = target.startsWith('http:') ? http : https;
      // Par l'IPv4 si YouTube refuse l'IPv6 : voir utils/youtubeNetwork.
      const req = module.get(target, { headers, family: familyFor(target) }, (res) => {
        const code = res.statusCode ?? 0;

        if (code >= 300 && code < 400 && res.headers.location && redirectsLeft > 0) {
          redirectsLeft -= 1;
          res.resume(); // la réponse d'une redirection n'a pas de corps utile
          follow(new URL(res.headers.location, target).toString());
          return;
        }
        if (code >= 400) {
          res.resume();
          reject(new Error(`HTTP ${code}`));
          return;
        }
        resolve(res);
      });

      req.on('error', reject);
      req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('délai dépassé')));
    };

    follow(url);
  });
}

/**
 * Attend que la sortie redemande des octets, ou qu'elle ferme.
 *
 * `close` autant que `drain` : si l'aval a été détruit — ffmpeg qui s'arrête,
 * préchargement annulé —, personne ne viendra vider le tampon et l'attente ne
 * finirait jamais.
 *
 * Les deux écouteurs se retirent l'un l'autre, et c'est le fond de l'affaire.
 * Une course entre deux `events.once` laisse le perdant accroché : sur un
 * fichier de vingt-cinq mégas, une dizaine de tranches suffisent à faire crier
 * Node au fuite de mémoire — et il a raison.
 */
function drained(out: import('stream').Writable) {
  return new Promise<void>((resolve) => {
    const done = () => {
      out.off('drain', done);
      out.off('close', done);
      resolve();
    };
    out.once('drain', done);
    out.once('close', done);
  });
}

/**
 * Verse une réponse dans la sortie, en respectant sa contre-pression.
 *
 * Sans l'attente sur `drain`, les tranches arriveraient bien plus vite que
 * ffmpeg ne les consomme et s'empileraient en mémoire — vingt-cinq mégas pour
 * un morceau, davantage pour une vidéo.
 *
 * Le compteur est passé de l'extérieur : quand la connexion casse en cours de
 * versement, l'appelant a besoin de savoir combien d'octets sont déjà partis
 * pour reprendre à la bonne place, et une valeur de retour serait perdue avec
 * l'exception.
 *
 * La fenêtre ne sert qu'au cas du serveur qui ignore les plages : il répond 200
 * et envoie le fichier entier, à charge pour nous d'en extraire ce qui avait été
 * demandé. Elle est donc sans effet sur le compteur, dont la reprise ne concerne
 * que l'autre cas — celui où chaque tranche est bien celle qu'on a réclamée.
 */
async function copyBody(
  res: import('stream').Readable,
  out: import('stream').Writable,
  counter: { received: number },
  slice: { skip: number; remaining: number | null } | null = null,
) {
  let skip = slice ? slice.skip : 0;
  let remaining = slice ? slice.remaining : null;

  for await (const raw of res) {
    counter.received += raw.length;

    let piece = raw;
    if (skip > 0) {
      const skipped = Math.min(skip, piece.length);
      skip -= skipped;
      piece = piece.subarray(skipped);
    }
    if (remaining !== null) {
      if (remaining <= 0) {
        res.destroy();
        return;
      }
      piece = piece.subarray(0, remaining);
      remaining -= piece.length;
    }
    if (!piece.length) continue;

    if (!out.write(piece)) {
      await drained(out);
      if (out.destroyed) {
        res.destroy();
        return;
      }
    }
  }
}

/**
 * Télécharge une adresse par tranches, et rend le tout comme un flux unique.
 *
 * `start` et `end` bornent ce qu'on veut du fichier, la fin comprise, comme les
 * bornes d'un en-tête `Range`. Ils servent au relais vidéo, qui doit rendre
 * exactement la plage que le navigateur lui a demandée — Safari commence par
 * réclamer `bytes=0-1` et refuse de lire si on lui sert autre chose.
 *
 * @param options.headers - En-têtes ajoutés à chaque tranche.
 * @param options.chunkBytes - Taille d'une tranche.
 * @param options.start - Premier octet voulu.
 * @param options.end - Dernier octet voulu, lui compris.
 */
function chunkedFetch(
  url: string,
  {
    headers = {},
    chunkBytes = CHUNK_BYTES,
    start = 0,
    end = null,
  }: { headers?: object; chunkBytes?: number; start?: number; end?: number | null } = {},
): import('stream').Readable {
  const out = new PassThrough();

  (async () => {
    let from = start;
    // La taille du fichier, apprise du `Content-Range` ; distincte de `end`,
    // qui dit seulement jusqu'où va la commande.
    let total = null;
    let failures = 0;

    for (;;) {
      const counter = { received: 0 };
      // Jamais au-delà de la borne : la dernière tranche est raccourcie.
      const to = end === null ? from + chunkBytes - 1 : Math.min(from + chunkBytes - 1, end);
      const requested = to - from + 1;

      try {
        const res = await request(
          url,
          Object.assign({}, headers, {
            Range: `bytes=${from}-${to}`,
          }),
        );

        /*
         * 200 : la source ne sait pas découper et envoie tout, depuis le
         * premier octet. Rien à recoudre, et rien à demander de plus
         * après celle-ci — mais si l'appelant voulait une plage, c'est
         * ici qu'il faut la tailler, faute de quoi il recevrait le
         * fichier entier à la place des octets demandés.
         */
        if (res.statusCode === 200) {
          await copyBody(res, out, counter, {
            skip: start,
            remaining: end === null ? null : end - start + 1,
          });
          break;
        }

        // « bytes 0-4194303/24600694 » : le dernier nombre dit où
        // s'arrêter, et évite une requête de trop dans le vide.
        const rangeMatch = /bytes \d+-\d+\/(\d+|\*)/.exec(res.headers['content-range'] || '');
        if (rangeMatch && rangeMatch[1] !== '*') total = Number(rangeMatch[1]);

        await copyBody(res, out, counter);
        failures = 0;
      } catch (err) {
        // Ce qui est déjà parti reste acquis : on reprend après, sans
        // le redemander — le renvoyer doublerait ces octets-là dans le
        // fichier obtenu.
        from += counter.received;
        failures += 1;
        if (failures > RETRIES) throw err;
        await pause(300 * failures);
        continue;
      }

      from += counter.received;

      if (out.destroyed) return;
      if (!counter.received) break;
      if (end !== null && from > end) break;
      if (total !== null && from >= total) break;
      // Taille inconnue : une tranche plus courte que demandée est la fin.
      if (total === null && counter.received < requested) break;
    }

    out.end();
  })().catch((err) => out.destroy(err));

  return out;
}

/**
 * Le même téléchargement, mais vers un fichier.
 *
 * Pour les appelants qui ne peuvent pas se contenter d'un flux. ffmpeg n'a
 * qu'une entrée standard : quand une commande recoud une image et un son venus
 * chacun de leur adresse, l'un des deux doit être posé quelque part d'abord.
 *
 * Un fichier a par ailleurs un mérite que le tuyau n'a pas : ffmpeg peut s'y
 * déplacer. Recopier une piste vidéo sans la réencoder demande de lire l'index
 * du conteneur, qui vit parfois à la fin.
 *
 * @param dest - Chemin à écrire.
 * @param options - Comme `chunkedFetch`.
 * @returns `dest`.
 */
async function fetchToFile(url: string, dest: string, options: object): Promise<string> {
  const fs: typeof import('fs') = require('fs');
  const { pipeline }: typeof import('stream/promises') = require('stream/promises');

  await pipeline(chunkedFetch(url, options), fs.createWriteStream(dest));
  return dest;
}

/*
 * `openRequest` sort d'ici pour le relais vidéo, qui a besoin de poser une
 * question à la source — sa taille — sans en tirer le moindre flux. Les
 * redirections suivies et le délai de garde sont exactement ceux qu'il lui faut,
 * et les réécrire ailleurs les ferait diverger.
 */
export { chunkedFetch, fetchToFile, request as openRequest, CHUNK_BYTES };
