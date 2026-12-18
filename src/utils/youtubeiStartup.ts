/**
 * youtubeiStartup — ce que coûtait au démarrage l'extracteur YouTube, et n'a
 * plus à coûter.
 *
 * Mesuré le 12/12/2026 (tests/perf/startup.js et youtube.js) :
 *
 *  - **jsdom.** `discord-player-youtubei` le charge dès son premier `require`,
 *    alors qu'il ne s'en sert que pour fabriquer des jetons PoToken
 *    (`generateWithPoToken`), option qu'IMP n'active pas. C'étaient ~650
 *    fichiers lus à chaque lancement — un quart de tout ce que le bot lit —, et
 *    sous Windows, à froid, chacun passe par l'antivirus. `deferJsdom()` le
 *    remplace par un module qui ne charge le vrai qu'au premier usage.
 *
 *  - **Le lecteur de YouTube.** La session youtubei.js était créée sans cache :
 *    à chaque lancement, le script du lecteur de YouTube (plusieurs Mo) était
 *    retéléchargé puis analysé d'un bloc — ~650 ms, dont ~600 ms pendant
 *    lesquelles le bot ne répondait à rien, tableau de bord compris.
 *    `installPlayerCache()` donne à la session un cache disque : le lecteur
 *    analysé y est gardé tant que YouTube n'en publie pas un nouveau.
 *
 * Seul le lecteur est gardé. Les données de session (identité de visiteur) sont
 * redemandées à chaque lancement, comme avant (`enable_session_cache: false`) :
 * les garder ne ferait gagner qu'une requête, et changerait ce que YouTube voit
 * du bot.
 */

import fs from 'fs';
import path from 'path';
import Module from 'module';

/** Lecteurs gardés, au plus : YouTube en publie un nouveau toutes les quelques semaines. */
const KEPT_PLAYERS = 3;

/**
 * Remplace jsdom par un module qui ne le charge qu'au premier usage.
 *
 * À appeler avant le premier `require('discord-player-youtubei')`. Celui-ci
 * garde l'objet exporté et n'y lit `JSDOM` qu'au moment de fabriquer un jeton :
 * le vrai module est alors chargé, et tout se passe comme s'il l'avait été dès
 * le départ.
 *
 * @returns `true` si le chargement est différé, `false` si jsdom est
 *   introuvable ou déjà chargé
 */
function deferJsdom(): boolean {
  let resolved;
  try {
    resolved = require.resolve('jsdom');
  } catch (e) {
    return false;
  }
  if (require.cache[resolved]) return false;

  let real: Record<string | symbol, unknown> | null = null;
  const load = () => {
    if (!real) {
      delete require.cache[resolved];
      real = require(resolved) as Record<string | symbol, unknown>;
    }
    return real;
  };

  const stub = new Module(resolved, module);
  stub.filename = resolved;
  stub.loaded = true;
  stub.exports = new Proxy(
    {},
    {
      get: (_, key) => load()[key],
      has: (_, key) => key in load(),
      ownKeys: () => Reflect.ownKeys(load()),
      getOwnPropertyDescriptor: (_, key) => {
        const descriptor = Object.getOwnPropertyDescriptor(load(), key);
        if (descriptor) descriptor.configurable = true;
        return descriptor;
      },
    },
  );
  require.cache[resolved] = stub;
  return true;
}

/** Le vrai jsdom a-t-il été chargé (et pas seulement son remplaçant) ? */
function jsdomLoaded() {
  try {
    const entry = require.cache[require.resolve('jsdom')];
    return !!entry && !(require('util') as typeof import('util')).types.isProxy(entry.exports);
  } catch (e) {
    return false;
  }
}

/**
 * Ne garde que les lecteurs les plus récents : chaque nouveau lecteur publié
 * par YouTube ajoute un fichier (~150 Ko).
 */
function prunePlayers(dir: string) {
  let entries;
  try {
    entries = fs
      .readdirSync(dir)
      .map((name) => {
        try {
          return { name, mtime: fs.statSync(path.join(dir, name)).mtimeMs };
        } catch (e) {
          return null;
        }
      })
      .filter((entry) => entry !== null)
      .sort((a, b) => b.mtime - a.mtime);
  } catch (e) {
    return;
  }
  for (const old of entries.slice(KEPT_PLAYERS)) {
    try {
      fs.rmSync(path.join(dir, old.name), { force: true, recursive: true });
    } catch (e) {}
  }
}

/**
 * Donne un cache disque aux sessions youtubei.js qui n'en ont pas.
 *
 * L'extracteur ne laisse pas passer d'option `cache` : il impose la sienne
 * (`undefined`, hors PoToken) après celles qu'on lui donne. On enveloppe donc
 * `Innertube.create`, que l'extracteur appelle sur la même classe. Une session
 * qui arrive avec son propre cache (le mode PoToken) le garde.
 *
 * @param dir - Dossier du cache, créé au besoin
 * @returns `true` si le cache est en place
 */
function installPlayerCache(dir: string): boolean {
  const yt: typeof import('youtubei.js') = require('youtubei.js');
  // Vue simplifiée de la classe : on remplace sa méthode statique `create`.
  type Create = ((this: unknown, options?: { cache?: unknown }) => Promise<unknown>) & { impPlayerCache?: boolean };
  const Innertube = (yt.Innertube || yt.default) as unknown as { create: Create } | undefined;
  if (!Innertube || typeof Innertube.create !== 'function') return false;
  if (Innertube.create.impPlayerCache) return true;

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    return false;
  }
  prunePlayers(dir);

  const original = Innertube.create;
  const withCache: Create = function createWithPlayerCache(this: unknown, options: { cache?: unknown } = {}) {
    if (options.cache) return original.call(this, options);
    return original.call(this, { ...options, cache: new yt.UniversalCache(true, dir), enable_session_cache: false });
  };
  withCache.impPlayerCache = true;
  Innertube.create = withCache;
  return true;
}

export { deferJsdom, jsdomLoaded, installPlayerCache, prunePlayers, KEPT_PLAYERS };
