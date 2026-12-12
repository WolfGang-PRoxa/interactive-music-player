/**
 * engine — Le compte de cette installation (GitHub ou Google) et la
 * synchronisation de ses données avec le service (`cloudflare/`).
 *
 * ## Le compte
 *
 * Il appartient à l'installation, pas aux visiteurs : seul le maître le voit
 * et le change (routes `/api/sync`, garde `local`). La connexion se fait dans
 * le navigateur du système : le service renvoie ensuite sur le tableau de bord
 * lui-même, `http://127.0.0.1:<port>/sync/callback?code=&nonce=`, et le bot
 * échange ce code contre la clé du poste. Le nonce, tiré ici et à usage
 * unique, est la seule chose qui lie ce retour à la demande : un retour sans
 * nonce attendu est refusé, d'où qu'il vienne.
 *
 * La clé est gardée dans `data/sync-account.json`, à côté du jeton du tableau
 * de bord et du `.env`, avec les mêmes droits restreints : le bot tourne dans
 * son propre processus Node et n'a pas le chiffrement de Windows qu'Electron
 * donne à Lantern.
 *
 * ## La synchronisation
 *
 * Trois états par élément (voir items.js) : celui de ce PC, celui du service,
 * et la base — l'empreinte sur laquelle les deux étaient d'accord la dernière
 * fois (`data/sync-state.json`). Ce qui n'a changé que d'un côté passe de
 * l'autre ; ce qui a changé des deux côtés passe par resolveConflict. Un envoi
 * donne toujours la base au service, qui le refuse (409) si l'élément a bougé
 * entre-temps : le tour suivant reprend avec la nouvelle version.
 *
 * Un tour au démarrage, quelques secondes après chaque modification (si un
 * élément diffère vraiment de la base : la position de lecture, qui change à
 * chaque morceau, n'en fait pas partie), et toutes les 5 minutes pour
 * récupérer ce que les autres PC ont changé. Hors ligne, rien ne casse : le
 * tour échoue, l'erreur va au journal une fois, et le suivant réessaie.
 */

const crypto = require('crypto');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { writeJsonAtomic, readJsonSafe, cleanStaleTemp } = require('../utils/atomicJson');
const { DATA_DIR } = require('../utils/dataDirs');
const defaultClient = require('./client');
const items = require('./items');
const { isOwnerAccount } = require('../utils/support');
const defaultLog = require('../utils/logger');

const CHANGE_DELAY_MS = 5_000;
const PERIOD_MS = 5 * 60_000;
const ACCOUNT_TTL_MS = 10 * 60_000;
const SIGN_IN_TTL_MS = 10 * 60_000;
const PROVIDERS = ['github', 'google'];

class SyncEngine {
  /**
   * @param {{ database: object, dataDir?: string, client?: object, log?: object, dirs?: object, device?: string }} options
   */
  constructor({ database, dataDir = DATA_DIR, client = defaultClient, log = defaultLog, dirs, device } = {}) {
    this.database = database;
    this.client = client;
    this.log = log;
    this.dirs = dirs;
    this.device = device || os.hostname() || 'PC';
    this.accountFile = path.join(dataDir, 'sync-account.json');
    this.stateFile = path.join(dataDir, 'sync-state.json');
    this.port = null;
    this.pending = new Map();
    this.info = null;
    this.infoAt = 0;
    this.lastSync = null;
    this.lastError = null;
    this.running = null;
    this.again = false;
    this.timer = null;
    this.period = null;
    this.onApplied = () => {};
    this._loadFiles();
  }

  _loadFiles() {
    cleanStaleTemp(this.accountFile);
    cleanStaleTemp(this.stateFile);
    const saved = readJsonSafe(this.accountFile, '[Sync]');
    this.account = saved && typeof saved.token === 'string' && saved.token ? saved : null;
    const state = readJsonSafe(this.stateFile, '[Sync]');
    this.state = state && state.base && typeof state.base === 'object' ? state : { account: null, base: {} };
    if (this.account && this.state.account !== this.account.account?.id)
      this.state = { account: this.account.account?.id || null, base: {} };
    this.lastSync = this.state.lastSync || null;
  }

  _saveAccount() {
    if (!this.account) {
      fs.rmSync(this.accountFile, { force: true });
      return;
    }
    writeJsonAtomic(this.accountFile, this.account);
    try {
      fs.chmodSync(this.accountFile, 0o600);
    } catch (e) {}
  }

  _saveState() {
    writeJsonAtomic(this.stateFile, { ...this.state, lastSync: this.lastSync });
  }

  /**
   * Branche la synchronisation : retour de connexion sur `port`, tour au
   * démarrage, après chaque modification et toutes les 5 minutes.
   *
   * @param {{ port: number, onApplied?: () => void }} options `onApplied` :
   *   des données reçues d'un autre PC viennent d'être posées ici.
   */
  start({ port, onApplied } = {}) {
    this.port = port;
    if (typeof onApplied === 'function') this.onApplied = onApplied;
    this.database.onChange(() => this._onLocalChange());
    this.period = setInterval(() => this.schedule(0), PERIOD_MS);
    this.period.unref?.();
    this.schedule(3_000);
  }

  stop() {
    clearInterval(this.period);
    clearTimeout(this.timer);
    this.period = null;
    this.timer = null;
  }

  _onLocalChange() {
    if (!this.account || this.applying) return;
    // Ne déranger le service que si un élément diffère vraiment de la base.
    clearTimeout(this._changeCheck);
    this._changeCheck = setTimeout(() => {
      if (this._localDiffers()) this.schedule(CHANGE_DELAY_MS);
    }, 500);
    this._changeCheck.unref?.();
  }

  _localDiffers() {
    const local = items.buildItems(this.database.getSyncSource(), this.dirs);
    const base = this.state.base;
    if (Object.keys(base).length !== local.size) return true;
    for (const [key, item] of local) if (base[key] !== item.hash) return true;
    return false;
  }

  /** Programme un tour dans `delay` ms (le plus proche l'emporte). */
  schedule(delay = 0) {
    if (!this.account) return;
    const at = Date.now() + delay;
    if (this.timer && this._timerAt <= at) return;
    clearTimeout(this.timer);
    this._timerAt = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.sync().catch(() => {});
    }, delay);
    this.timer.unref?.();
  }

  // ----- Compte -----

  get signedIn() {
    return Boolean(this.account);
  }

  /** Ce que l'interface affiche (jamais la clé). */
  status() {
    const info = this.info;
    return {
      service: this.client.serviceUrl(),
      signedIn: this.signedIn,
      account: this.account ? this.account.account : null,
      device: this.account ? this.account.device : null,
      identities: info ? info.identities || [] : [],
      used: info ? info.used : null,
      quota: info ? info.quota : null,
      devices: info ? (info.devices || []).length : null,
      lastSync: this.lastSync,
      syncing: Boolean(this.running),
      error: this.lastError,
    };
  }

  /** Infos du compte, relues auprès du service au plus toutes les 10 minutes (ou tout de suite si `force`). */
  async refreshAccount(force = false) {
    if (!this.account) return null;
    if (!force && this.info && Date.now() - this.infoAt < ACCOUNT_TTL_MS) return this.info;
    try {
      this.info = await this.client.account(this.account.token);
      this.infoAt = Date.now();
      return this.info;
    } catch (err) {
      this._handleError(err, 'account');
      return null;
    }
  }

  /** Le propriétaire des applications est-il reconnu (identité GitHub vérifiée par le service) ? */
  async isOwner() {
    return isOwnerAccount(await this.refreshAccount());
  }

  _newNonce(kind, provider) {
    const now = Date.now();
    for (const [nonce, p] of this.pending) if (p.expire < now) this.pending.delete(nonce);
    const nonce = crypto.randomBytes(24).toString('base64url');
    this.pending.set(nonce, { kind, provider, expire: now + SIGN_IN_TTL_MS });
    return nonce;
  }

  _checkProvider(provider) {
    if (!PROVIDERS.includes(provider)) throw Object.assign(new Error('Unknown sign-in provider.'), { status: 400 });
    if (!this.port) throw Object.assign(new Error('The dashboard is not listening yet.'), { status: 503 });
  }

  /** Adresse à ouvrir dans le navigateur pour se connecter. */
  beginSignIn(provider) {
    this._checkProvider(provider);
    const nonce = this._newNonce('signin', provider);
    return this.client.signInUrl({ provider, port: this.port, nonce, device: this.device });
  }

  /** Adresse à ouvrir pour rattacher une autre identité (GitHub ou Google) au compte connecté. */
  async beginLink(provider) {
    this._checkProvider(provider);
    if (!this.account) throw Object.assign(new Error('Sign in first.'), { status: 409 });
    const nonce = this._newNonce('link', provider);
    const { url } = await this.client.startLink(this.account.token, {
      provider,
      port: this.port,
      nonce,
      device: this.device,
    });
    return url;
  }

  /**
   * Retour du navigateur (`/sync/callback`) : échange le code.
   * @returns {Promise<{ ok: boolean, kind?: string, message?: string, code?: string }>}
   */
  async finishSignIn(code, nonce) {
    const pending = typeof nonce === 'string' ? this.pending.get(nonce) : null;
    if (!pending || pending.expire < Date.now() || typeof code !== 'string' || !code) {
      return { ok: false, code: 'expired', message: 'This sign-in request has expired: start it again.' };
    }
    this.pending.delete(nonce);
    try {
      if (pending.kind === 'link') {
        if (!this.account) return { ok: false, code: 'signin', message: 'Sign in first.' };
        await this.client.exchange(code, nonce, this.account.token);
        await this.refreshAccount(true);
        this.lastError = null;
        this.log.info(`[Sync] ${pending.provider} identity linked to the account.`);
        return { ok: true, kind: 'link' };
      }
      const data = await this.client.exchange(code, nonce);
      const previous = this.account?.account?.id || null;
      this.account = {
        token: data.token,
        account: data.account,
        device: data.device,
        service: this.client.serviceUrl(),
        since: new Date().toISOString(),
      };
      this._saveAccount();
      if (previous !== data.account.id || this.state.account !== data.account.id) {
        this.state = { account: data.account.id, base: {} };
        this.lastSync = null;
        this._saveState();
      }
      this.info = null;
      this.lastError = null;
      await this.refreshAccount(true);
      this.log.info(`[Sync] Signed in with ${data.account.provider} as ${data.account.name}.`);
      this.schedule(0);
      return { ok: true, kind: 'signin' };
    } catch (err) {
      this.log.warn(`[Sync] Sign-in failed: ${err.message}`);
      return { ok: false, code: err.code || 'failed', message: err.message };
    }
  }

  async removeIdentity(id) {
    if (!this.account) throw Object.assign(new Error('Sign in first.'), { status: 409 });
    this.info = await this.client.removeIdentity(this.account.token, id);
    this.infoAt = Date.now();
  }

  /** Déconnecte ce PC ; ses données restent ici, et sur le service pour les autres PC. */
  async signOut() {
    if (!this.account) return;
    try {
      await this.client.signOut(this.account.token);
    } catch (err) {
      this.log.warn(`[Sync] The service did not confirm the sign-out: ${err.message}`);
    }
    this._forget();
    this.log.info('[Sync] Signed out.');
  }

  _forget() {
    this.account = null;
    this.info = null;
    this.state = { account: null, base: {} };
    this.lastSync = null;
    this.lastError = null;
    clearTimeout(this.timer);
    this.timer = null;
    this._saveAccount();
    fs.rmSync(this.stateFile, { force: true });
  }

  _handleError(err, during) {
    const code = err.code || null;
    const signature = `${code}|${err.message}`;
    if (this._lastLogged !== signature) {
      this._lastLogged = signature;
      this.log.warn(`[Sync] ${during === 'sync' ? 'Sync' : 'Account check'} failed: ${err.message}`);
    }
    this.lastError = { code, message: err.message, at: new Date().toISOString() };
    // Ce PC a été déconnecté du compte (depuis un autre PC, ou compte supprimé) : il oublie sa clé.
    if (err.status === 401 && code === 'signin') this._forget();
  }

  // ----- Synchronisation -----

  /** Un tour de synchronisation ; un appel pendant un tour en demande un autre juste après. */
  async sync() {
    if (!this.account) return this.status();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this._run()
      .catch((err) => this._handleError(err, 'sync'))
      .finally(() => {
        this.running = null;
        if (this.again && this.account) {
          this.again = false;
          this.schedule(1_000);
        }
      });
    await this.running;
    return this.status();
  }

  async _run() {
    const token = this.account.token;
    const local = items.buildItems(this.database.getSyncSource(), this.dirs);
    const listed = await this.client.listItems(token);
    const remote = new Map((listed.items || []).map((i) => [i.key, i.hash]));
    const base = this.state.base;
    const keys = [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)])].sort(
      (a, b) => items.keyRank(a) - items.keyRank(b) || a.localeCompare(b),
    );
    let applied = 0;
    let sent = 0;

    const read = async (hash) => JSON.parse(await this.client.readBlob(token, hash));
    const apply = (key, value) => {
      this.applying = true;
      try {
        items.applyItem(this.database, key, value, this.dirs);
      } finally {
        this.applying = false;
      }
      applied++;
    };
    const send = async (key, json, hash, from) => {
      try {
        await this.client.putItem(token, key, json, hash, from || '');
        sent++;
        return true;
      } catch (err) {
        if (err.code === 'conflict') {
          this.again = true;
          return false;
        }
        throw err;
      }
    };
    const remove = async (key, from) => {
      try {
        await this.client.deleteItem(token, key, from);
        sent++;
        return true;
      } catch (err) {
        if (err.code === 'conflict') {
          this.again = true;
          return false;
        }
        throw err;
      }
    };
    // La valeur de ce PC a-t-elle bougé depuis le début du tour ? (Alors le tour suivant s'en occupe.)
    const movedHere = (key, hash) => {
      const now = items.buildItems(this.database.getSyncSource(), this.dirs).get(key);
      return (now ? now.hash : undefined) !== hash;
    };

    for (const key of keys) {
      const l = local.get(key);
      const lh = l ? l.hash : undefined;
      const r = remote.get(key);
      const b = base[key];
      if (lh === r) {
        if (r) base[key] = r;
        else delete base[key];
        continue;
      }
      if (lh === b) {
        // Changé sur le service seulement.
        if (movedHere(key, lh)) continue;
        apply(key, r ? await read(r) : undefined);
        if (r) base[key] = r;
        else delete base[key];
        continue;
      }
      if (r === b) {
        // Changé sur ce PC seulement.
        if (l) {
          if (await send(key, l.json, lh, r)) base[key] = lh;
        } else if (r) {
          if (await remove(key, r)) delete base[key];
        } else delete base[key];
        continue;
      }
      // Changé des deux côtés.
      if (movedHere(key, lh)) continue;
      const remoteValue = r ? await read(r) : undefined;
      const { value, extra } = items.resolveConflict(key, l ? l.value : undefined, remoteValue);
      this.log.info(`[Sync] ${key} changed on this PC and on another one: merged.`);
      apply(key, value);
      for (const e of extra) apply(e.key, e.value);
      if (value === undefined) {
        if (r && (await remove(key, r))) delete base[key];
        continue;
      }
      const json = JSON.stringify(value);
      const hash = items.hashOf(json);
      if (hash === r) base[key] = r;
      else if (await send(key, json, hash, r)) base[key] = hash;
    }

    // Les éléments ajoutés par une fusion (copie d'une playlist) partent au tour suivant.
    if (this._localDiffers()) this.again = true;
    this.lastSync = new Date().toISOString();
    this.lastError = null;
    this._lastLogged = null;
    this._saveState();
    if (applied || sent) {
      this.log.info(`[Sync] ${applied} item(s) received, ${sent} sent.`);
      this.info = null;
    }
    if (applied) {
      try {
        this.onApplied();
      } catch (err) {
        this.log.error(`[Sync] Refresh after sync failed: ${err.message}`);
      }
    }
  }
}

let shared = null;

/** L'instance du bot (créée au premier appel, sur la base de données du bot). */
function getEngine() {
  if (!shared) shared = new SyncEngine({ database: require('../database/Database') });
  return shared;
}

module.exports = { SyncEngine, getEngine, PROVIDERS };
