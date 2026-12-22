# 05 — Tableau de bord

[← Sommaire](README.md)

Le tableau de bord est une application web servie par le bot lui-même. Il pilote
la lecture en temps réel et double la totalité des commandes Discord.

---

## Serveur

[`WebServer.ts`](../../../src/web/WebServer.ts) est un singleton qui assemble :

- un serveur **HTTP** Express : fichiers statiques et routes `/api/*` ;
- un serveur **WebSocket** (`ws`) partageant le même port ;
- l'agrégation de l'état complet (`getState`) et sa diffusion.

L'écoute se fait sur `HOST:PORT`, **`127.0.0.1:3000` par défaut**. Au démarrage,
le navigateur est ouvert automatiquement après 5 secondes si aucun client n'est
connecté, sur une URL contenant le jeton d'accès.

### Découpage des responsabilités

| Fichier | Rôle |
|---|---|
| [`WebServer.ts`](../../../src/web/WebServer.ts) | Cycle de vie, agrégation d'état, diffusion |
| [`auth.ts`](../../../src/web/auth.ts) | Jeton d'accès HTTP et WebSocket |
| [`oauth.ts`](../../../src/web/oauth.ts), [`sessions.ts`](../../../src/web/sessions.ts) | Trajet OAuth Discord, sessions d'onglet |
| [`owner.ts`](../../../src/web/owner.ts), [`guests.ts`](../../../src/web/guests.ts) | Propriétaire de l'installation, carnet des invités |
| [`permissions.ts`](../../../src/web/permissions.ts) | Ce qu'un invité a le droit de faire |
| [`cloudflare.ts`](../../../src/web/cloudflare.ts), [`oauthRelay.ts`](../../../src/web/oauthRelay.ts) | Publication du tableau de bord sur l'internet, relais de retour OAuth |
| [`routes/api.ts`](../../../src/web/routes/api.ts) | Routes HTTP |
| [`routes/auth.ts`](../../../src/web/routes/auth.ts) | Trajet d'authentification d'un invité |
| [`uploadService.ts`](../../../src/web/uploadService.ts), [`chunkedUpload.ts`](../../../src/web/chunkedUpload.ts) | Réception et intégration des imports, envoi en morceaux |
| [`websocket/wsHandler.ts`](../../../src/web/websocket/wsHandler.ts) | Routeur de messages |
| [`websocket/handlers/`](../../../src/web/websocket/handlers/) | Logique métier, un module par domaine |

---

## Routes HTTP

Toutes sont protégées par le jeton ([07 — Sécurité](07-securite.md)).

| Route | Rôle |
|---|---|
| `GET /api/state` | État complet, en secours si le WebSocket est indisponible |
| `GET /api/invite` | Lien d'invitation du bot sur un nouveau serveur Discord |
| `GET /api/stream` | Flux audio d'une piste, pour le lecteur du navigateur |
| `GET /api/download` | Téléchargement transcodé, 32 combinaisons format/qualité (MP3, M4A, FLAC, WAV, OGG, OPUS, WEBM, MP4) |
| `GET /api/video-info` | Résolution d'une URL vidéo via yt-dlp, cache mémoire d'une heure |
| `GET /api/video-stream` | Relais des octets de la vidéo, plages honorées ; l'adresse résolue est signée pour le bot et ne vaut pas pour un invité |
| `POST /api/upload` | Import de fichier, flux brut avec en-tête `X-File-Name` |
| `GET /api/docs` | Sommaire de la documentation embarquée, dans la langue demandée |
| `GET /api/docs/content` | Source Markdown d'un document, désigné par son identifiant et sa langue |
| `GET /api/download-dir` | Dossier de téléchargement courant, et le défaut auquel il se compare |
| `POST /api/download-dir` | Choix du dossier, validé avant d'être retenu ; corps vide pour revenir au défaut |
| `GET /api/browse-dirs` | Sous-dossiers d'un chemin de la machine hôte, pour le sélecteur |
| `GET /api/version` | Version en cours d'exécution — `dev` ou l'étiquette de la version publiée |
| `GET /api/clients` | Nombre de tableaux de bord connectés, et adresse où ouvrir le tableau de bord ; consulté par l'application de bureau |

`/api/docs` inventorie `docs/` à chaque appel, depuis la **version en cours
d'exécution** et non depuis la racine partagée : la documentation affichée est
donc celle du code qui tourne. Les identifiants renvoyés forment la liste
blanche du service de contenu — celui-ci ne construit jamais de chemin à partir
de la requête, il cherche l'identifiant dans l'inventaire qu'il vient d'établir.
C'est ce qui met une remontée de dossier hors sujet plutôt que hors la loi.

Les deux routes acceptent un paramètre `lang`, celui du tableau de bord : `docs/`
est rangé par langue — `docs/fr/`, `docs/en/`… —, les identifiants restent les
mêmes partout, et le lecteur ne demande jamais autre chose que la langue de son
interface. La valeur reçue subit le même traitement que l'identifiant : elle est
comparée aux dossiers que le serveur a lui-même lus, jamais assemblée en chemin.
L'inventaire part du dossier de la langue retenue, et **jamais de `docs/`** :
parcourue depuis la racine partagée, l'arborescence rendrait les dossiers de
langue eux-mêmes comme autant de groupes, et le sommaire du lecteur se muerait en
sélecteur de langue — alors que la langue ne se choisit que dans les réglages.
Une langue absente de `docs/` retombe sur le français, en bloc.

`/api/invite` assemble l'adresse depuis l'application réellement connectée
(`client.generateInvite`, portées `bot` et `applications.commands`) : un
identifiant écrit en dur dans la page finit par désigner une autre application,
et Discord répond alors « application inconnue ». C'est une route HTTP et non un
champ de l'état, car `/api/state` refuse de répondre tant que le bot n'a rejoint
aucun serveur — précisément le cas où ce lien est le seul recours.

`/api/stream` sert, dans l'ordre : le fichier de cache de préchargement s'il
existe, sinon le fichier local s'il est sous une racine autorisée, sinon un
transcodage MP3 à la volée du flux distant.

### Requêtes Range

Les deux premières branches passent par `serveFileWithRange()`, qui répond
`206 Partial Content` avec le bon `Content-Range`, borne les fins hors limites,
gère la forme suffixe (`bytes=-500`), et renvoie `416` sur une plage
inatteignable. Une plage illisible est ignorée : le fichier entier est servi.

**C'est indispensable au déplacement dans la piste.** Sans réponse `206`, le
navigateur doit télécharger depuis le début pour atteindre la position demandée.
La branche du cache de préchargement annonçait `Accept-Ranges: bytes` tout en
ignorant l'en-tête `Range` : au rechargement du tableau de bord, la lecture ne
reprenait qu'une fois le téléchargement arrivé à la position enregistrée.

Le transcodage distant, lui, est intrinsèquement séquentiel (`Transfer-Encoding:
chunked`) et ne peut pas honorer de plage — raison de plus pour que le
préchargement alimente le cache.

### Routes d'authentification

Quatre routes échappent au préfixe `/api` et sont portées par
[`routes/auth.ts`](../../../src/web/routes/auth.ts) :

| Route | Rôle |
|---|---|
| `GET /auth/discord` | Départ vers `discord.com`, jeton constaté et rangé dans le `state` |
| `GET /auth/discord/callback` | Retour de Discord : code échangé, session ouverte, retour au tableau de bord |
| `GET /auth/state` | Qui est connecté sur cet onglet, et ce qu'il a le droit de faire |
| `POST /auth/logout` | Ferme la session de cet onglet |

Les deux premières sont **ouvertes sans jeton** (`PUBLIC_PATHS` dans
[`auth.ts`](../../../src/web/auth.ts)) : celui qui clique le lien posté dans le
tchat du salon vocal n'a par définition rien pour s'authentifier, c'est
justement ce qu'il vient chercher. Voir
[07 — Sécurité](07-securite.md#authentification).

---

## Protocole WebSocket

### Messages serveur → client

| Type | Charge utile |
|---|---|
| `state` | État complet (voir ci-dessous), émis sur événement |
| `progress` | `{ progress, isPlaying, isPaused, botStats }` — émis chaque seconde, ~200 octets |
| `log` | Une entrée de journal `{ timestamp, level, text }` |
| `logsHistory` | Les 200 dernières entrées, à la connexion |
| `error` | `{ message }`, affiché en notification |
| `status` | `{ status: 'restarting' \| 'shutting_down', … }` |
| `memory` | Échantillons de mémoire, tant que le panneau latéral les demande |
| `speakers` | Qui parle à l'instant, pour l'encadré d'activité vocale |
| `permissionDenied` | Un message a été refusé à un invité — le droit qui manquait |
| `shareResult`, `controlRevoked` | Suites d'un geste de partage, pour le maître et pour l'invité |
| `rightRequestResult`, `rightRequestAnswered`, `rightRequested` | Une demande de droit : la réponse à l'invité qui demande, la décision de l'administrateur, et la sonnerie chez celui-ci |
| `tunnelState` | État du tunnel, à l'ouverture de sa fenêtre |
| `trackFormats` | Formats et débits réellement disponibles pour une piste |

### Messages client → serveur

56 types, déclarés dans la table de routage
[`handlers/index.ts`](../../../src/web/websocket/handlers/index.ts). Chaque
domaine correspond à un module de `handlers/` :

| Domaine | Messages |
|---|---|
| Lecture | `play`, `pause`, `resume`, `skip`, `previous`, `stop`, `seek`, `setPlayMode`, `syncProgress`, `startPlaybackSource` |
| File d'attente | `removeTrack`, `playNow`, `moveOrInsertTrack`, `clearQueue`, `removeFromHistory`, `clearHistory` |
| Playlists | `createPlaylist`, `renamePlaylist`, `deletePlaylist`, `reorderPlaylists`, `addPlaylistTrack`, `addTrackToPlaylist`, `removeTrackFromPlaylist`, `movePlaylistTrack`, `setActivePlaybackSource`, `insertTransition`, `setTransitionTarget` |
| Serveur Discord | `selectChannel`, `setDefaultChannel`, `updateSettings`, `toggleVoiceDetection`, `leaveGuild` |
| Piste | `setTrackQuality`, `requestTrackFormats`, `requestTrackLoudness`, `setTrackLoudness`, `downloadTrack` |
| Partage du contrôle | `sendInviteLink`, `admitGuest`, `shareControl`, `revokeControl`, `requestRight`, `answerRightRequest`, `muteRightRequests` |
| Tunnel | `tunnelState`, `tunnelInstall`, `tunnelMount`, `tunnelUnmount` |
| Système | `requestState`, `clientLog`, `memoryStream`, `startupFadeinConsumed`, `restartBot`, `shutdownBot` |

Les quatre derniers domaines sont **réservés au maître de session** : ils
n'apparaissent pas dans la fenêtre de partage et un invité qui les enverrait à
la main serait refusé par [`permissions.ts`](../../../src/web/permissions.ts)
(voir [07 — Sécurité](07-securite.md#droits-partagés)). Partager, publier le
tableau de bord sur l'internet ou éteindre le bot ne sont pas des commandes de
lecture.

`leaveGuild` fait quitter au bot un serveur Discord — la corbeille des réglages,
après confirmation du nom. La file de lecture est détruite avant le départ, puis
les tableaux de bord restés sur ce serveur sont rebasculés sur un autre
(`WebServer.reassignClients`), faute de quoi ils ne recevraient plus aucun
état. À distinguer de l'interrupteur voisin, qui ne fait que masquer le serveur
dans les listes de ce navigateur — un réglage local, sans effet sur le bot.

Le menu contextuel d'une piste locale n'ouvre pas son dossier : un navigateur ne
peut pas commander l'explorateur de fichiers de la machine qui l'affiche. Il
propose à la place « Copier le chemin d'accès », qui met `track.url` dans le
presse-papiers — l'utilisateur colle ce chemin où il veut. Tout est côté client,
aucun message WebSocket n'est échangé.

### Structure de l'état

```js
{
  guildId, selectedVoiceChannelId,
  guilds: [ { id, name, voiceChannels: [ { id, name, userCount, botConnected, isPlaying } ] } ],
  currentTrack, progress: { current, currentMs, total, totalMs, percent },
  mixTransition: null | { sortante: { url, positionMs, dureeMs, ratio },
                          entrante: { url, positionMs, dureeMs, ratio, track } },
  isPlaying, isPaused, isTransitioning, repeatMode, volume,
  listenerWait: null | { playing },   // lecture gelée, salon vidé de ses humains
  settings: { duckingEnabled, duckingLevel, duckingDelay, duckingFade,
              broadcastMode, playbackSpeed, mixEnabled, mixDuration, mixType, … },
  queue: [...], history: [...], playlists: [...],
  activePlaybackSource, playlistCurrentIndex,
  speakers: [userId], ignoredVoiceUsers: [userId],
  members: [ { id, displayName, avatar } ],
  botStats: { memory, uptime, timestamp }
}
```

Chaque piste est enrichie par `formatTrackWithPreload()` de `isPreloaded`,
`isPreloading` et `preloadProgress`.

`progress.currentMs` et `progress.totalMs` sont toujours exprimés dans le temps
du fichier, vitesse de lecture non appliquée — quel que soit le mode de
diffusion. C'est le navigateur qui divise par `playbackSpeed` au moment
d'afficher les deux durées, et c'est aussi dans cette échelle que sont attendues
les demandes de repositionnement. Le rapport `currentMs / totalMs` donne donc
directement la barre de progression. La position que rend
`queue.node.getTimestamp()` suit la même échelle, mais pas sa durée totale, déjà
divisée par la vitesse : `buildProgress()` la recalcule depuis la piste.

`mixTransition` n'est renseigné qu'en diffusion commune, pendant un fondu
enchaîné du bus de mixage : deux morceaux sonnent alors ensemble, et la file du
serveur ne déclare le second courant qu'au terme de la superposition. Le
tableau de bord s'en sert pour annoncer le titre entrant dès le début du fondu
et pour animer les deux lignes de la playlist à la fois — ce que la diffusion
personnelle déduit toute seule de ses deux éléments `<audio>`.

---

## Routage des messages

[`wsHandler.ts`](../../../src/web/websocket/wsHandler.ts) ne contient **aucune
logique métier**. Il assemble un contexte et délègue :

```js
await handler({
    ws, data, webServer, player,
    queue: player.queues.get(currentGuildId),
    currentGuildId,
    dispatch: (payload) => handleMessage(ws, payload, webServer),
});
```

`dispatch` permet à un handler d'en réutiliser un autre — `playNow` s'appuie sur
`play`. `data` est systématiquement remplacé par `{}` s'il est absent, ce qui
dispense chaque handler de s'en prémunir.

### Ajouter un message

1. Écrire la fonction dans le module de
   [`handlers/`](../../../src/web/websocket/handlers/) correspondant au domaine,
   avec la signature `(ctx)`.
2. L'exporter.
3. Ajouter la ligne `monMessage: monModule.handleMonMessage,` dans
   [`handlers/index.ts`](../../../src/web/websocket/handlers/index.ts).

Le routeur n'est jamais modifié.

---

## La boucle de rafraîchissement

`WebServer.start()` installe un `setInterval` d'une seconde qui, pour chaque
serveur :

1. fait avancer la position du lecteur virtuel en mode personnel ;
2. détecte le déclenchement d'un enchaînement DJ ;
3. appelle `preloadManager.update()` ;
4. diffuse **uniquement la progression** (`broadcastProgress`).

L'état complet part sur événement — piste changée, file modifiée, réglage
touché — par `broadcastState`. Cette séparation repose sur
`getPlaybackPosition()`, qui calcule la position sans reformater les pistes.

### Ce qui rendait le tour de seconde coûteux

Avant cette séparation, chaque tick rediffusait l'état complet : tous les salons
vocaux, tous les membres, la file, l'historique et **toutes les playlists**.
Chaque piste passait par `getTrackPreloadInfo()`, qui enchaînait environ quatre
`fs.existsSync` et un `fs.statSync`.

| Pistes | Avant — blocage / message | Après |
|---|---|---|
| 10 | 0,3 ms / 8 Ko | ~0 ms / 216 octets |
| 50 | 1,6 ms / 40 Ko | ~0 ms / 216 octets |
| 200 | 6,5 ms / 119 Ko | ~0 ms / 216 octets |
| 500 | 16,2 ms / 277 Ko | ~0 ms / 216 octets |

La charge utile périodique ne dépend plus du nombre de pistes.

### Les trois mesures appliquées

1. **Progression seule au tour de seconde** — `broadcastProgress` n'envoie que
   `{ progress, isPlaying, isPaused, botStats }`.
2. **Index mémoire du cache de préchargement** — `PreloadManager.cacheIndex`
   remplace la relecture disque ; le statut d'une piste passe de 32,4 µs à
   1,3 µs. Une URL `http(s)` court-circuite désormais le test de fichier local,
   qui ne pouvait de toute façon rien trouver.
3. **Pas de réémission à l'identique** — `broadcastState` compare une signature
   de l'état, `botStats` exclu (son horodatage change à chaque appel et rendrait
   toute comparaison inutile), et n'envoie rien si elle est inchangée.

Cet intervalle n'est jamais arrêté : il n'existe pas de méthode `stop()`.

---

## Robustesse

L'initialisation d'un client est isolée dans `_initClient()`, appelée sous
`try/catch` depuis `wss.on('connection')`. Une exception y survenant — par
exemple `getState()` sur un état inattendu — était auparavant une exception non
interceptée qui **terminait le processus** : une connexion au tableau de bord au
mauvais moment suffisait à arrêter le bot. Le client fautif reçoit désormais un
message d'erreur puis est déconnecté ; le bot poursuit.

Les messages entrants sont protégés de la même façon : `ws.on('message')`
enveloppe l'appel au routeur.

Plus haut, `uncaughtException` et `unhandledRejection` sont branchés sur
`dieLoudly()` dans [`index.ts`](../../../src/index.ts). Ces deux gestionnaires
**ne rattrapent rien** : ils écrivent `[FATAL]` dans le journal, puis laissent
le processus mourir. C'est délibéré — poursuivre après une erreur dont personne
n'a prévu la forme laisserait tourner un bot dans un état inconnu, ce qui est
pire que l'arrêt. Ce qu'ils apportent est la **trace** : le bot tournant sans
console, ce que Node écrit de lui-même sur `stderr` avant de mourir ne se voit
nulle part, et un jeton refusé au login sortait ainsi sans un mot dans
`data/logs/`.

> `SIGTERM` n'est toujours pas traité — seul `SIGINT` l'est, avec le fondu de
> sortie de [06 — Persistance](06-persistance.md#fondu-de-sortie).

Un *heartbeat* de 30 secondes (`ping`/`pong`) ferme les connexions mortes.

---

## Frontend

Environ 34 000 lignes de TypeScript strict, en modules ES, dans
[`src/web/client/`](../../../src/web/client/). esbuild les regroupe en deux
fichiers, que [`index.html`](../../../src/web/public/index.html) charge depuis
`public/build/` : `head.js` dans l'en-tête, avant le premier rendu, et `app.js`
en bas de page.

Lancé depuis le code, le bot les construit à la première ouverture de la page,
puis à chaque modification ([`clientBuild.ts`](../../../src/web/clientBuild.ts)) :
il suffit de recharger. L'application de bureau les livre déjà construits. Les
messages échangés avec le bot ont les mêmes types des deux côtés
([`src/types/dashboard.ts`](../../../src/types/dashboard.ts)) : un champ renommé
d'un seul côté ne passe plus la vérification des types.

| Fichier | Rôle |
|---|---|
| `state.ts` | État partagé, préférences, internationalisation |
| `websocket.ts` | Connexion, reconnexion automatique, envoi |
| `boot.ts`, `store.ts`, `controls.ts`, `dom.ts` | Mise en route, valeurs partagées, accès aux éléments de la page |
| `app.ts` | Chef d'orchestre : lecteur, réglages, lecture personnelle |
| `player.ts`, `mediaSession.ts`, `loudnessGain.ts` | Barre de progression, durées, commandes du système, gain de niveau |
| `queue.ts`, `searchHistory.ts`, `downloadTarget.ts` | File d'attente, historique, champ d'ajout et sa destination |
| `playlists.ts`, `playlistTabsScroll.ts`, `transitions.ts` | Onglets de playlists et aiguillages |
| `video.ts`, `qualityMenu.ts` | Lecture vidéo, visualiseur, menus de qualité et de format |
| `logs.ts`, `clientErrors.ts` | Terminal de journaux, remontée des erreurs du navigateur |
| `drawer.ts`, `drawerWidgets.ts`, `memoryBreakdown.ts` | Panneau latéral de statistiques |
| `docs.ts` | Lecteur de cette documentation, pagination en colonnes |
| `loginGate.ts`, `account.ts`, `sharedControl.ts`, `shareTunnel.ts` | Connexion Discord, compte, partage du contrôle, tunnel |
| `versions.ts`, `githubMenu.ts` | Version en cours et gestes GitHub |
| `settingsModal.ts`, `speedPad.ts`, `customSelect.ts`, `outputLevel.ts`, `shortcuts.ts` | Contrôles d'interface |
| `deviceMode.ts`, `touchDrawers.ts`, `touchDragDrop.ts`, `dragPreview.ts`, `scrollLock.ts`, `scrollFade.ts` | Adaptation au tactile et au petit écran |
| `layoutPersistence.ts` | Disposition des boîtes : déplacement, échange, redimensionnement, sauvegarde |
| `tooltipSystem.ts`, `faviconAnimator.ts`, `headerButtonAnimations.ts`, `particlePath.ts`, `theme.ts`, `themeBlend.ts` | Habillage, thème choisi |

Les treize feuilles de style sont assemblées par `@import` dans
[`style.css`](../../../src/web/public/style.css), seule feuille référencée par
`index.html`.

Importer un module ne fait que définir ce qu'il fournit. Ce qui agit sur la page
attend son `start()`, que [`boot.ts`](../../../src/web/client/boot.ts) appelle
dans un ordre écrit noir sur blanc ; `app.ts` vient en dernier. Les valeurs que
plusieurs modules modifient vivent dans `store.ts`, et `byId()` désigne un
élément écrit dans `index.html` :
[`tests/clientDom.js`](../../../tests/clientDom.js) vérifie que chacun existe.

### Disposition des boîtes

[`layoutPersistence.ts`](../../../src/web/client/layoutPersistence.ts) place
les boîtes sur une grille de 48 colonnes à cellules carrées. La boîte saisie suit
le pointeur au pixel près, et un emplacement en pointillés montre, calé sur la
grille, où elle se posera. Le reste obéit à cinq règles :

- **aucun aimant** — une boîte que rien ne heurte ne bouge pas, et un espace vide
  reste vide ;
- **au-dessus d'un espace libre**, la boîte s'y cale, ou glisse vers la place
  libre la plus proche, sans rien pousser ;
- **au-dessus d'une autre boîte**, dès que la moitié de la plus petite des deux
  est recouverte, les deux **échangent leur place** ; si leurs tailles diffèrent,
  ce qui gêne descend, juste assez ;
- **une boîte verrouillée ne bouge jamais** — la viser est refusé, et elle arrête
  un redimensionnement comme un mur ;
- **tout part de la disposition du début du geste** — rebrousser chemin remet les
  voisines en place, et Échap annule.

Les voisines ne se réarrangent qu'après 150 ms d'une même décision : traverser
le tableau d'un geste vif ne le bouscule pas. Le système précédent recalculait
tout à chaque mouvement depuis la disposition qu'il venait de bousculer, puis
tassait toutes les boîtes vers le haut — y compris celle qu'on venait de poser.

Le moteur de placement, `layoutEngine`, est pur : ni DOM ni
stockage. [`tests/cardLayout.js`](../../../tests/cardLayout.js) le vérifie hors
navigateur, dispositions tirées au hasard comprises. Deux pièges tiennent aux
feuilles de style, et aucun ne se voit dans un diff :

- les animations passent par `translate`, `scale` et l'API Web Animations, jamais
  par `transform`. `.card` déclare une transition `!important` sur `transform`,
  qui l'emporte sur toute transition posée en ligne : c'est elle qui rendait les
  déplacements instantanés ;
- une boîte redimensionnée s'étire par des marges négatives, jamais par une
  largeur explicite. Celle-ci compterait dans la taille des colonnes `1fr`, qui
  s'élargiraient toutes le temps du geste et feraient déborder la grille.

Une cellule suit la largeur de la fenêtre, le contenu d'une boîte non. Là où une
boîte serait plus basse que son contenu, `stretchToFit` insère des rangées dans
toute la largeur de la grille : les bords alignés le restent, et la disposition
enregistrée n'est pas touchée. `savedAfterGesture` traduit ensuite un geste fait
sur la grille étirée en positions à enregistrer.
[`tests/layout.js`](../../../tests/layout.js) le vérifie dans un vrai navigateur,
de 390 à 2560 px de large.

### Découpage inachevé

[`app.ts`](../../../src/web/client/app.ts) fait encore 3 900 lignes et concentre des
responsabilités que les autres modules ont commencé à reprendre : la lecture
personnelle et le fondu enchaîné, surtout.

### Duplication à surveiller

`formatMs` dans
[`player.ts`](../../../src/web/client/player.ts) doit rester aligné sur
`formatMs` de [`src/utils/duration.ts`](../../../src/utils/duration.ts) : c'est le
client qui rend la timeline, à partir des millisecondes et non de la chaîne
envoyée par le serveur.
