/**
 * support — Le bouton « Buy Me a Coffee », que seul le propriétaire des
 * applications de WolfGang-PRoxa peut cacher.
 *
 * Même mécanisme dans toutes ces applications (modèle : `src/server/support.mjs`
 * de Lantern) :
 *
 *  - un dossier commun sur le PC : `%APPDATA%\WolfGang-PRoxa`
 *    (`~/.config/wolfgang-proxa` ailleurs) ;
 *  - le choix « cacher le bouton » dans `soutien.json` de ce dossier
 *    (`{ "masque": true }`) : caché dans une application, le bouton l'est dans
 *    toutes celles qui lisent ce fichier. Le nom du fichier et sa clé sont
 *    ceux des autres applications : ils ne se traduisent pas ;
 *  - le choix ne compte, et le réglage n'apparaît, que si le propriétaire est
 *    reconnu sur ce PC : le compte connecté (src/sync/) a l'identité GitHub du
 *    propriétaire, vérifiée par le service. Pour tout autre, le bouton reste.
 *
 * Dans IMP, le tableau de bord sert aussi des invités : le bouton n'est caché
 * que dans la vue du maître, jamais dans la leur (choix de Romain, 12/12/2026).
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SUPPORT_URL = 'https://buymeacoffee.com/wolfgang_proxa';

/** Le compte GitHub WolfGang-PRoxa, par son identifiant numérique (il ne change pas si le login change). */
const OWNER_GITHUB_ID = 194086681;

function publisherDir(env = process.env) {
  if (env.WOLFGANG_PROXA_DIR) return env.WOLFGANG_PROXA_DIR;
  if (process.platform === 'win32')
    return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'WolfGang-PRoxa');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'wolfgang-proxa');
}

const prefFile = (env?: NodeJS.ProcessEnv) => path.join(publisherDir(env), 'soutien.json');

function readPref(env?: NodeJS.ProcessEnv) {
  try {
    return JSON.parse(fs.readFileSync(prefFile(env), 'utf8')) || {};
  } catch (e) {
    return {};
  }
}

/**
 * Le compte renvoyé par le service (GET /v1/account) est-il celui du
 * propriétaire ? Il faut une réponse du service, et l'identité GitHub du
 * propriétaire parmi celles du compte. Sans compte, hors ligne ou avec une
 * connexion Google seule : non.
 */
function isOwnerAccount(info: { identities?: Array<{ id: string }> } | null) {
  if (!info || !Array.isArray(info.identities)) return false;
  return info.identities.some((i) => i && i.id === `github:${OWNER_GITHUB_ID}`);
}

/**
 * Ce que voit celui qui ouvre le tableau de bord.
 *
 * @param who `owner` : le propriétaire
 *   est reconnu sur ce PC ; `master` : la vue est celle du maître.
 */
function supportView(
  { owner, master }: { owner: boolean; master: boolean },
  env?: NodeJS.ProcessEnv,
): { url: string; hidden: boolean; canHide: boolean } {
  const canHide = Boolean(owner && master);
  return { url: SUPPORT_URL, hidden: canHide && readPref(env).masque === true, canHide };
}

/**
 * Cache ou réaffiche le bouton dans toutes les applications de ce PC.
 * L'appelant a vérifié que c'est le propriétaire.
 */
function setHidden(hidden: boolean, env?: NodeJS.ProcessEnv) {
  const file = prefFile(env);
  const pref = readPref(env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(
    tmp,
    JSON.stringify({ ...pref, masque: Boolean(hidden), modifie: new Date().toISOString() }, null, 2) + '\n',
  );
  fs.renameSync(tmp, file);
}

export { SUPPORT_URL, OWNER_GITHUB_ID, publisherDir, isOwnerAccount, supportView, setHidden };
