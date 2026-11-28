/**
 * version — Quelle version du bot tourne.
 *
 * Une seule source : le `package.json` livré avec le code. L'application de
 * bureau se met à jour d'un bloc (electron-updater) et pose `IMP_PACKAGED=1`
 * dans l'environnement du bot qu'elle livre : c'est alors une version publiée,
 * nommée par son numéro. Lancé depuis un clone du dépôt, c'est du code en cours
 * d'écriture, affiché « DEV (x.y.z) ».
 */

const fs = require('fs');
const path = require('path');

/** Racine du code : deux niveaux au-dessus de ce fichier. */
const CODE_ROOT = path.resolve(__dirname, '..', '..');

function packageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(CODE_ROOT, 'package.json'), 'utf8'));
    return pkg && pkg.version ? String(pkg.version) : null;
  } catch (e) {
    return null;
  }
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ type: 'release'|'dev', tag: string, packageVersion: string|null }}
 */
function currentVersion(env = process.env) {
  const version = packageVersion();
  if (env.IMP_PACKAGED === '1' && version) {
    return { type: 'release', tag: `v${version}`, packageVersion: version };
  }
  return { type: 'dev', tag: 'dev', packageVersion: version };
}

/** Libellé court pour les journaux : « v0.1.0 » ou « DEV (0.1.0) ». */
function versionLabel(version = currentVersion()) {
  return version.type === 'release' ? version.tag : `DEV (${version.packageVersion || '?'})`;
}

module.exports = { CODE_ROOT, currentVersion, versionLabel };
