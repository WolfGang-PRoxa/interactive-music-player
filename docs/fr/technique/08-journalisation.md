# 08 — Journalisation

[← Sommaire](README.md)

---

## Usage

```js
const log = require('../utils/logger');   // chemin relatif au fichier

log.debug('[Ducking Debug] Détection parole - Début');
log.info('[Player] ▶ En lecture : ' + track.title);
log.success('[Bot] Connecté à Discord');
log.warn('[Upload] Extension refusée : ' + name);
log.error('[Player] Erreur de lecture :', err);   // une Error garde sa pile
```

**`console.*` ne doit plus être utilisé dans `src/`** (hors `web/public/`, qui
s'exécute dans le navigateur). Le logger est le seul point d'entrée.

---

## Niveaux

| Niveau | Sévérité | Usage |
|---|---|---|
| `debug` | 10 | Traces internes, détail de diagnostic |
| `info` | 20 | Déroulement normal |
| `success` | 20 | Étape réussie notable — variante d'`info`, distinguée à l'affichage |
| `warn` | 30 | Anomalie non bloquante |
| `error` | 40 | Échec |

`LOG_LEVEL` fixe le seuil (défaut `debug`, donc tout passe). `success` partage
la sévérité d'`info` : filtrer à `info` conserve les deux.

Les sorties de sévérité `warn` et supérieure vont sur `stderr`, les autres sur
`stdout`.

---

## Ce que ce module a remplacé

Auparavant, [`WebServer.js`](../../../src/web/WebServer.js) **remplaçait
`console.log`, `console.warn`, `console.error` et `console.info`** au chargement
du module, pour capter les messages et les envoyer au tableau de bord. Deux
défauts en découlaient.

**Un couplage inversé.** Le module web pilotait la journalisation de toute
l'application. Charger `WebServer` avait pour effet de bord de modifier
`console` globalement.

**Un niveau deviné à partir du texte.** Le niveau était déduit par recherche de
sous-chaînes :

```js
else if (u.includes('WARN') || u.includes('WARNING') || u.includes('ATTENTION'))
    detectedLevel = 'WARN';
```

Un message français parfaitement normal contenant « attention » était donc
classé comme avertissement. La même heuristique existait **en double** côté
client, dans `logs.js`, où elle réécrivait le niveau de toute entrée `INFO`.

Le niveau est désormais fixé au point d'appel, et les deux heuristiques ont été
retirées.

---

## Architecture

Le logger est **autonome** : il n'a aucune dépendance vers le serveur web. Le
couplage est inversé — `WebServer` s'abonne à lui.

```
   modules applicatifs
          │  log.info(...)
          ▼
   ┌──────────────┐
   │   Logger     │
   └──────┬───────┘
          ├──► process.stdout / stderr        (terminal)
          ├──► historique en mémoire (200)     (nouveaux clients)
          ├──► abonnés                         (WebServer → WebSocket)
          └──► tampon → logs/interactive-music-player.log (regroupé, rotation)
```

### Abonnement

```js
log.subscribe((entry) => { /* entry = { timestamp, level, text } */ });
```

Renvoie une fonction de désabonnement. `WebServer` l'utilise dans son
constructeur pour diffuser chaque entrée aux clients WebSocket connectés.

`log.getHistory()` renvoie les 200 dernières entrées, envoyées à la connexion
d'un client sous le type `logsHistory`.

### Mise en forme des arguments

| Type | Rendu |
|---|---|
| `string` | tel quel |
| `Error` | `err.stack`, message et pile conservés |
| objet | `util.inspect(obj, { depth: 2, breakLength: Infinity })`, sur une ligne |
| autre | `String(arg)` |

Le traitement des `Error` est une correction notable : l'ancienne mise en forme
utilisait `JSON.stringify`, qui réduit une `Error` à `{}`. Le tableau de bord
n'affichait donc rien d'exploitable pour diagnostiquer une panne.

### Écriture disque

Un seul fichier, en rotation, selon le standard « Erreurs et logs » des
applications de l'auteur ([`logCore.js`](../../../src/utils/logCore.js)) :

- `interactive-music-player.log`, puis `.1.log` et `.2.log` : environ 1 Mo
  chacun, trois fichiers au plus ; au-delà, le plus ancien disparaît ;
- dans le dossier des données : `%APPDATA%\Interactive Music Player\logs` pour
  l'application de bureau, `data/logs` pour un clone du dépôt.

Le bot et l'application de bureau écrivent **dans le même fichier** : la taille
est relue avant chaque écriture, pour que la rotation faite par l'un soit vue
par l'autre. L'application y ajoute ses propres lignes (`[app]`, `[window]`) et
ce que le processus du bot écrit sur sa sortie (`[node]`) : un module
introuvable, une erreur de syntaxe, tout ce qui précède l'ouverture du journal.
Sous l'application, le bot ne recopie plus rien sur sa sortie standard, que
personne ne lit.

Les lignes sont **regroupées** : écriture après 250 ms ou 64 entrées. `flush()`
force l'écriture et est branché sur `process.on('exit')`.

Format de ligne — date, niveau, version, partie de l'application, message ; la
suite d'un message sur plusieurs lignes est décalée de quatre espaces :

```
2026-12-11 15:02:11 ERROR v0.2.0 [bot] [WebServer] Play error: Error: …
    at …
```

### Secrets

Rien de ce qui ouvre un accès n'atteint le disque ni le terminal du tableau de
bord : les valeurs des variables dont le nom contient `TOKEN`, `SECRET`,
`PASSWORD` ou `KEY`, le jeton du tableau de bord, et les formes connues (jeton
Discord, jetons GitHub, JWT, jeton de tunnel Cloudflare, en-têtes
`Authorization`, paramètres `?token=`). Le dossier personnel devient
`%USERPROFILE%`.

Les journaux des versions 0.1.0 et avant (un fichier par démarrage,
`latest.log`, `desktop-process.log`) sont supprimés au premier lancement.

---

## Configuration

`log.configure()` est appelée une fois, au chargement de
[`WebServer.js`](../../../src/web/WebServer.js) :

```js
log.configure({
  dir: (process.env.IMP_LOG_DIR || '').trim() || path.join(process.cwd(), 'data', 'logs'),
  level: process.env.LOG_LEVEL || 'debug',
  version: currentVersion().packageVersion || '?',
  echo: process.env.IMP_SUPERVISOR !== 'desktop',
});
```

`IMP_LOG_DIR` est posée par l'application de bureau. Sans appel à
`configure()`, le logger n'écrit que sur la sortie standard. C'est le cas pour
[`deploy-commands.js`](../../../src/deploy-commands.js), qui ne charge pas le
serveur web.

---

## Ce que voit l'utilisateur

Le serveur prévient le tableau de bord par `webServer._sendError(notice, error)` :
`notice` porte une clé de traduction (`locales/*.json`), son texte de repli et
ses valeurs. L'utilisateur lit un message dans sa langue, qui dit ce qui s'est
passé et quoi faire — jamais une trace technique.

Pour un **vrai échec**, l'appelant passe aussi l'erreur (qu'il a journalisée) :
le bouton de copie de la notification devient « Copier les détails » (heure,
version, message, erreur technique sans secrets ; sa première ligne seulement,
sans chemins, pour un invité), et la notification propose « Ouvrir le journal »
dans la fenêtre de l'application, « Signaler un problème » ailleurs. Voir
[`js/problems.js`](../../../src/web/public/js/problems.js).

« Signaler un problème », dans les réglages et sur les écrans de panne de
l'application, ouvre la page « New issue » du dépôt remplie avec la version, le
système et — pour le propriétaire seulement — les 40 dernières lignes du journal
([`report.js`](../../../src/web/report.js), route `/api/report`).

Les erreurs non prévues sont toutes capturées : celles du bot
([`index.js`](../../../src/index.js), qui les écrit puis s'arrête), celles du
processus principal de l'application et de ses fenêtres
([`journal.ts`](../../../desktop/src/main/journal.ts)), celles du navigateur
(`clientErrors.js`).

---

## Journaux côté client

Le tableau de bord peut renvoyer ses propres messages au serveur par le message
WebSocket `clientLog` :

```js
window.MusicPlayer.sendWS({ type: 'clientLog', data: { source: 'Video', message: '…' } });
```

Ils sont journalisés en `info` avec le préfixe fourni, puis rediffusés comme
toute autre entrée.
