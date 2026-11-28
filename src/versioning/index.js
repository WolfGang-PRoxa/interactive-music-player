/**
 * versioning — Façade du système de versions.
 *
 * Rassemble ce que le tableau de bord a besoin de savoir (quelle version tourne,
 * lesquelles existent, lesquelles sont déjà sur le disque) et traduit un choix
 * de l'utilisateur en point d'entrée à lancer.
 *
 * Voir `locations.js` pour la disposition sur le disque et les garde-fous,
 * `installer.js` pour le téléchargement.
 */

const locations = require('./locations');
const github = require('./github');
const installer = require('./installer');

/**
 * État complet du système de versions, tel que consommé par le menu déroulant.
 *
 * L'échec de l'appel à GitHub n'est pas une erreur fatale : il est rapporté
 * dans `erreur` et le catalogue reste utilisable, réduit aux versions déjà
 * présentes sur le disque. Hors ligne, on peut donc toujours revenir à une
 * version installée ou au développement.
 *
 * @returns {Promise<object>}
 */
async function catalog() {
  const current = locations.currentVersion();
  const installedList = installer.listInstalled();
  const byTag = new Map(installedList.map((i) => [i.tag, i]));

  let releases = [];
  let error = null;
  try {
    // `forcer` : le menu doit refléter les releases publiées à l'instant où
    // l'utilisateur l'ouvre, pas celles de sa précédente ouverture.
    releases = await github.listReleases({ force: true });
  } catch (err) {
    error = { message: err.message, status: err.status || null };
  }

  const entries = releases.map((r) => {
    const installed = byTag.get(r.tag);
    return {
      tag: r.tag,
      name: r.name,
      publishedAt: r.publishedAt,
      prerelease: r.prerelease,
      installed: !!installed,
      installedAt: installed ? installed.installedAt : null,
      current: current.type === 'release' && current.tag === r.tag,
      orphan: false,
    };
  });

  // Une version installée dont la release a disparu du dépôt reste lançable :
  // elle est sur le disque, et l'utilisateur doit pouvoir y revenir.
  const knownTags = new Set(entries.map((e) => e.tag));
  for (const installed of installedList) {
    if (knownTags.has(installed.tag)) continue;
    entries.push({
      tag: installed.tag,
      name: installed.tag,
      publishedAt: null,
      prerelease: false,
      installed: true,
      installedAt: installed.installedAt,
      current: current.type === 'release' && current.tag === installed.tag,
      orphan: true,
    });
  }

  const basePackageVersion = (locations.readPackage(locations.devRoot()) || {}).version || null;
  const releaseList = withoutBundledDuplicate(entries, {
    bundled: locations.baseFromInstaller() && locations.devAvailable(),
    packageVersion: basePackageVersion,
  });

  return {
    current: {
      type: current.type,
      tag: current.tag,
      packageVersion: current.packageVersion,
      bundled: current.type === 'dev' && locations.baseFromInstaller(),
    },
    dev: {
      tag: locations.DEV_TAG,
      // Le code de base déployé par l'installeur : affiché par sa version,
      // pas comme « DEV » (voir locations.baseFromInstaller).
      bundled: locations.baseFromInstaller(),
      available: locations.devAvailable(),
      current: current.type === 'dev',
      packageVersion: basePackageVersion,
    },
    releases: releaseList,
    repository: github.repository(),
    versionsDir: locations.VERSIONS_DIR,
    error,
  };
}

/**
 * Retire du catalogue la release que le code de base est déjà.
 *
 * Sous l'application de bureau, le code de base est la release que
 * l'installeur a déployée : le menu la montre déjà, sous « vX.Y.Z — installée
 * avec l'application ». La même release, encore proposée au téléchargement,
 * apparaissait une seconde fois, et la choisir en aurait installé une copie à
 * côté. Une copie déjà présente dans `versions/` reste listée : elle est sur
 * le disque, l'utilisateur doit pouvoir la lancer ou la désinstaller.
 *
 * @param {object[]} entries - Entrées du catalogue
 * @param {{ bundled: boolean, packageVersion: string|null }} base
 * @returns {object[]}
 */
function withoutBundledDuplicate(entries, base) {
  if (!base.bundled || !base.packageVersion) return entries;
  const version = String(base.packageVersion).trim().replace(/^v/i, '');
  return entries.filter((e) => e.installed || String(e.tag).trim().replace(/^v/i, '') !== version);
}

/**
 * Point d'entrée Node à lancer pour une version donnée.
 *
 * @param {string} tag - Tag de release, ou `dev` pour le dépôt de développement
 * @returns {{ entryPoint: string, type: 'dev'|'release', tag: string }}
 * @throws {Error} si la version n'est pas disponible localement
 */
function resolveEntryPoint(tag) {
  if (tag === locations.DEV_TAG) {
    const entryPoint = locations.entryPointFor(locations.devRoot());
    if (!locations.devAvailable()) {
      throw new Error(`Development version not found (${entryPoint}).`);
    }
    return { entryPoint, type: 'dev', tag: locations.DEV_TAG };
  }

  const dir = installer.installedDir(tag);
  if (!dir) throw new Error(`Version ${tag} is not installed.`);
  return { entryPoint: locations.entryPointFor(dir), type: 'release', tag };
}

/** La version demandée est-elle déjà celle qui tourne ? */
function isCurrent(tag) {
  const current = locations.currentVersion();
  return current.tag === tag;
}

module.exports = {
  DEV_TAG: locations.DEV_TAG,
  catalog,
  uninstall: installer.uninstall,
  locations,
  isCurrent,
  github,
  installer,
  install: installer.install,
  cleanTempDirs: installer.cleanTempDirs,
  resolveEntryPoint,
  withoutBundledDuplicate,
  currentVersion: locations.currentVersion,
};
