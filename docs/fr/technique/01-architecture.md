# 01 — Architecture

[← Sommaire](README.md)

---

## Arborescence

```
src/
├── index.ts                  Point d'entrée : client Discord, player, ducking, arrêt
├── config.ts                 Constantes et valeurs par défaut (non modifiées à l'exécution)
├── deploy-commands.ts        Script d'enregistrement des commandes slash
│
├── audio/
│   ├── PlaybackSession.ts    État de lecture par serveur (schéma déclaré)
│   ├── DuckingManager.ts     Détection de parole → pilotage du volume
│   ├── VolumeController.ts   Fondus progressifs sur le nœud audio
│   ├── PlayerEvents.ts       Écouteurs d'événements discord-player
│   ├── PresenceManager.ts    Arrivée et départ du bot selon l'occupation du salon
│   ├── PreloadManager.ts     Cache disque des pistes distantes
│   ├── rangeStream.ts        Téléchargement par tranches, pour contourner le bridage
│   ├── LocalFilePlayer.ts    Utilitaires de scan de dossiers audio
│   ├── LoudnessAnalyzer.ts   Mesure LUFS d'un fichier, par FFmpeg
│   ├── loudness.ts           Conversion mesure + cible → gain, sans rien connaître d'audio
│   ├── channelQueue.ts       La file d'attente, rangée salon vocal par salon vocal
│   ├── transitions.ts        Aiguillages posés entre deux titres d'une playlist
│   ├── videoSource.ts        Résolution du flux d'image d'une piste
│   ├── playbackSettings.ts   Vitesse et effets de mix, quel que soit le chemin audio
│   └── mix/                  Bus de mixage : la diffusion commune, deux pistes superposables
│       ├── format.ts         Format d'échange PCM et découpage en trames
│       ├── input.ts          Résolution d'une piste en entrée FFmpeg
│       ├── MixSource.ts      Un morceau décodé, avec gain et filtre
│       ├── MixBus.ts         Le flux permanent envoyé à Discord
│       ├── MixEngine.ts      Orchestration par serveur et pilotage de la file
│       ├── playerBridge.ts   Routage des méthodes du lecteur vers le bus
│       └── index.ts          Registre des bus, un par serveur
│
├── broadcast/
│   └── BroadcastManager.ts   Modes de diffusion, salons personnels
│
├── commands/                 Commandes slash Discord (une par fichier)
│
├── database/
│   ├── Database.ts           Réglages par serveur + playlists globales
│   └── PlaybackStateManager.ts  Instantané et restauration de la lecture
│
├── utils/
│   ├── logger.ts             Journalisation applicative
│   ├── atomicJson.ts         Lecture/écriture JSON résistantes aux crashs
│   ├── mediaPaths.ts         Garde-fou des chemins servis au client
│   ├── downloadDir.ts        Dossier où sont écrits les fichiers téléchargés
│   ├── downloadFormats.ts    Conteneurs proposés au téléchargement → arguments FFmpeg
│   ├── mp3.ts                Analyse d'un MP3 partiel, pour reprendre un préchargement
│   ├── artwork.ts            Pochette de repli, servie par le bot plutôt qu'un tiers
│   ├── setAsideQueue.ts      File mise de côté par une playlist
│   ├── historyOrder.ts       Réinsertion d'un historique dans une file LIFO
│   ├── paths.ts              Comparaison et nettoyage de chemins
│   ├── duration.ts           Formatage et analyse des durées
│   ├── version.ts            Version en cours, lue dans package.json
│   ├── dataDirs.ts           Dossiers des données légères et lourdes
│   ├── embeds.ts             Encadrés Discord
│   └── permissions.ts        Vérifications de permissions Discord
│
├── types/                  Types partagés entre modules
│
└── web/
    ├── WebServer.ts          Serveur HTTP + WebSocket, agrégation de l'état
    ├── auth.ts               Jeton d'accès (HTTP et WebSocket)
    ├── oauth.ts              Trajet OAuth2 Discord
    ├── sessions.ts           Sessions d'onglet, courte durée
    ├── owner.ts              Compte propriétaire de l'installation
    ├── guests.ts             Carnet des invités déjà venus
    ├── permissions.ts        Ce qu'un invité a le droit de faire
    ├── cloudflare.ts         Publication du tableau de bord sur l'internet
    ├── oauthRelay.ts         Relais de retour OAuth du partage rapide
    ├── uploadService.ts      Réception et intégration des fichiers importés
    ├── chunkedUpload.ts      Fichiers envoyés en morceaux, recollés
    ├── routes/api.ts         Routes HTTP (stream, download, upload, video-info)
    ├── routes/auth.ts        Trajet d'authentification d'un invité
    ├── websocket/
    │   ├── wsHandler.ts      Routeur des messages WebSocket
    │   ├── handlerUtils.ts   Helpers partagés par les handlers
    │   └── handlers/         Un module par domaine + table de routage
    └── public/               Frontend servi tel quel (HTML, CSS, JS)
```

Le dossier `data/`, créé à l'exécution, n'est pas versionné :

```
data/
├── settings.json           Réglages par serveur + playlists globales
├── playback_state.json     Dernier état de lecture connu
├── dashboard-token         Jeton d'accès généré au premier démarrage
├── owner.json              Compte propriétaire de l'installation
├── guests.json             Carnet des invités déjà venus
├── sessions.json           Sessions Discord ouvertes
├── uploads/                Fichiers importés, nommés par empreinte
├── cache/                  Pistes distantes préchargées en MP3
├── downloads/              Fichiers téléchargés, si aucun autre dossier n'est choisi
└── logs/                   interactive-music-player.log, en rotation (3 × 1 Mo)
```

L'application de bureau range ces données ailleurs : `.env` et `data/` dans
`%APPDATA%\Interactive Music Player`, `uploads/`, `cache/` et `downloads/` dans
`%LOCALAPPDATA%\Interactive Music Player` (ou le dossier des fichiers choisi dans
ses réglages), le journal dans `%APPDATA%\Interactive Music Player\logs`. Voir
[10 — Versions](10-versions.md).

Le dossier `tools/` porte l'outillage Windows, sans lien avec le processus du
bot — aucun module de `src/` ne le référence :

```
Create shortcut.vbs       Point d'entrée double-cliquable, à la racine
Start bot.vbs             Démarrage direct, sans passer par un raccourci
tools/
├── create-shortcut.ps1   Assistant WPF : choix de l'emplacement, écriture du .lnk
├── start-bot.vbs         Cible du raccourci : appelle le .ps1 sans fenêtre
├── start-bot.ps1         Vérifications, installation, démarrage du bot
└── icon.ico              Icône du raccourci, redessinée si absente, non versionnée
```

**Pourquoi des `.vbs`.** Le raccourci lance `wscript.exe start-bot.vbs`, qui
appelle PowerShell avec un style de fenêtre `0`. C'est le seul moyen sous
Windows de démarrer un script sans qu'aucune console n'existe : un `.bat`, ou
un `.lnk` pointant sur `powershell.exe -WindowStyle Hidden`, fait toujours
clignoter un terminal — visible à l'écran et dans la barre des tâches — avant
de le masquer. Le `.lnk` vise `wscript.exe` explicitement, et non le `.vbs`,
car certaines machines associent les `.vbs` à `cscript.exe`, qui lui ouvrirait
une console.

`Start bot.vbs` et `tools/start-bot.vbs` sont volontairement le même appel, à
un chemin relatif près : le premier est le point d'entrée que l'on double-clique
dans le dossier du projet, le second la cible stable du `.lnk`. Les garder
distincts évite qu'un raccourci existant dépende d'un fichier de la racine, où
l'utilisateur est le plus susceptible de renommer ou déplacer quelque chose.
Aucun des deux ne porte de logique : tout est dans `start-bot.ps1`.

**La fenêtre de lancement.** Le bot tournant sans console, ce que celle-ci
portait est repris ailleurs : le déroulé du démarrage et les erreurs par la
fenêtre WPF de `start-bot.ps1`, le détail par `data/logs/`, l'arrêt par le
bouton d'extinction du tableau de bord (`shutdownBot`, voir
[05](05-tableau-de-bord.md)).

Cette fenêtre s'affiche à **chaque** lancement, et non plus à la seule première
utilisation. Elle liste les étapes réellement à faire — les dépendances et
l'enregistrement des commandes n'apparaissent que si `node_modules` manque — et
marque chacune d'un point en attente, d'un anneau qui tourne, d'une coche verte,
d'une coche ambre pour un échec non bloquant, ou d'une croix rouge. Sur une
croix, le déroulé s'arrête et le pied de la fenêtre porte le motif, un extrait
du journal et le bouton qui débloque : télécharger Node.js, ouvrir `.env`,
ouvrir les journaux.

Trois points méritent d'être connus avant d'y toucher :

- **Le signal de « prêt » est le port du tableau de bord.** Le bot l'ouvre dès
  le lancement de son processus, avant la connexion à Discord
  (`webServer.listen` dans `src/index.ts`) : une simple connexion TCP sur
  `127.0.0.1:PORT` prouve donc que le tableau de bord peut s'afficher, ce que
  l'existence du processus ne prouve pas. Le tableau de bord dit ensuite
  lui-même ce qui attend la fin du démarrage. La fenêtre s'efface dès que le
  port répond, et le navigateur est ouvert par le bot lui-même
  (`WebServer.start`), jamais par le script.
- **Un port déjà ouvert arrête le lancement.** Sans cette vérification
  préalable, un second démarrage mourrait sur un port occupé pendant que
  l'attente ci-dessus réussirait aussitôt — un faux succès. La fenêtre annonce
  alors que le bot tourne déjà et offre trois cartes : ouvrir le tableau de
  bord, redémarrer, éteindre.
- **La configuration est vérifiée avant l'installation.** L'ordre n'est pas
  indifférent : `npm run deploy` a besoin du jeton Discord, et il n'est rejoué
  que lorsque `node_modules` manque. Le vérifier après aurait condamné les
  commandes slash à n'être jamais enregistrées sur un dossier fraîchement
  récupéré.

Un échec immédiat — jeton refusé, module cassé — resterait invisible : l'étape
de démarrage surveille donc le processus, et celle du tableau de bord rend la
main au bout de quatre-vingt-dix secondes plutôt que d'attendre sans fin.

**Piloter un bot déjà lancé.** Les cartes « Redémarrer » et « Éteindre »
n'ajoutent aucun point d'accès : elles empruntent le canal du tableau de bord,
une WebSocket authentifiée sur laquelle transitent `restartBot` et
`shutdownBot` (`src/web/websocket/handlers/systemHandlers.ts`). Exposer
l'extinction du process une seconde fois, en HTTP, aurait élargi la surface
d'attaque sans rien apporter. Le jeton voyage en query — forme acceptée par
`auth.extractToken` aussi bien pour `/api` que pour la poignée de main
WebSocket.

L'extinction demande confirmation, comme la fenêtre de maintenance du tableau
de bord : couper la lecture d'un serveur entier ne doit pas tenir à un clic de
travers. Le redémarrage, lui, part directement — la lecture reprend où elle en
était. Les deux rendent compte d'eux-mêmes en rejouant le moteur d'étapes : le
port qui tombe, puis qui revient.

Une seule addition côté bot : `GET /api/clients`, qui rend le nombre de
tableaux de bord connectés et l'adresse où en ouvrir un. Le clic ouvre toujours
un onglet : le compte, qui ne distingue pas cette machine d'un invité ou d'un
téléphone, ne fait que renseigner la carte. L'adresse est celle de
`oauth.publicUrl()`, où vit la session Discord — ouvert sur l'interface
d'écoute, l'onglet redemandait la connexion à un propriétaire déjà connecté. Le
jeton voyage en en-tête `Authorization` : passé en query, il vaut une
redirection vers l'adresse nettoyée, dont `Invoke-RestMethod` perd le cookie.

Quatre pièges de Windows PowerShell 5.1 et de GDI+ sont désamorcés dans ces
scripts, et doivent le rester :

| Piège | Conséquence | Parade en place |
|---|---|---|
| Un `.ps1` sans BOM est lu en page de codes ANSI | Toute l'interface perd ses accents | Les deux `.ps1` sont en **UTF-8 avec BOM** ; les `.vbs`, en ASCII pur |
| `Start-Process -PassThru -RedirectStandardOutput` renvoie un `ExitCode` toujours nul | Une commande réussie est lue comme un échec | Aucune redirection .NET : `cmd` redirige lui-même (`1> … 2>&1`) |
| Un scriptblock invoqué par `&` s'exécute dans la portée de l'appelant, pas dans celle de sa définition | Les blocs `Start`/`Poll` d'une étape ne voient pas les paramètres de la fonction qui les a créés | Ils lisent leurs données dans l'étape courante (`CurrentStep`) et n'écrivent que dans des variables `$script:` |
| `GraphicsPath` et `GeometryGroup` remplissent en pair-impair par défaut | Les recouvrements de la note de musique se percent mutuellement | `FillMode = Winding` côté GDI+, `FillRule="Nonzero"` côté XAML |

Deux noms sont également à éviter dans ces scripts : `$host`, variable réservée
en lecture seule, et tout paramètre qui reprendrait le nom d'un élément de
l'interface — PowerShell ne distingue pas la casse, et le paramètre l'emporte.

---

## Séquence de démarrage

`npm start` exécute [`src/index.ts`](../../../src/index.ts), dans cet ordre :

**1. Correctif Windows.** Avant tout `require`, `child_process.spawn` est
enveloppé pour forcer `windowsHide: true`. Sans cela, chaque appel à FFmpeg ou
yt-dlp fait apparaître une fenêtre de console. Le correctif doit précéder les
autres imports pour couvrir les bibliothèques tierces.

**2. Enregistrement des filtres de vitesse.** 286 filtres FFmpeg `speed_x_xx`
sont déclarés (voir [02 — Lecture audio](02-lecture-audio.md#vitesse-de-lecture)).

**3. Validation de l'environnement.** L'absence de `DISCORD_TOKEN` interrompt le
démarrage.

**4. Création du client Discord** avec les intentions `Guilds`,
`GuildVoiceStates` et `GuildMessages`.

**5. Ouverture du serveur web** (`webServer.listen`), puis chargement des
commandes depuis `src/commands/`. Le tableau de bord est servi dès ce moment,
dans un état _démarrage_ : jusqu'à `ClientReady`, les messages WebSocket et les
routes HTTP qui demandent Discord, une file ou le lecteur sont écartés, et la
page affiche un bandeau (voir [05](05-tableau-de-bord.md)). L'application de
bureau ouvre ainsi sa fenêtre en une ou deux secondes.

**6. Initialisation de discord-player**, enregistrement des extracteurs, des
écouteurs d'événements et du gestionnaire de préchargement.

**7. Connexion à Discord.** À l'événement `ClientReady` :
- annonce de la version en cours ;
- choix du salon d'ouverture — le favori à l'allumage, le dernier visité à la
  reprise (voir [06](06-persistance.md#database)) ;
- le serveur web reçoit le client, lève la barrière du démarrage et sert les
  tableaux de bord ouverts entre-temps (`webServer.start`) ;
- restauration de l'état de lecture sauvegardé, préchargement suspendu jusqu'au
  bout ;
- programmation de la sauvegarde périodique (toutes les 5 s) et du filet de
  sécurité de la règle de présence (toutes les 30 s).

```
index.js
  ├─ patch spawn (win32)
  ├─ dieLoudly : uncaughtException, unhandledRejection
  ├─ AudioFilters : speed_0_20 … speed_3_05, muffled
  ├─ installBridge()            (lecteur discord-player → bus de mixage)
  ├─ new Client(...)
  ├─ webServer.listen(PORT, HOST)   (tableau de bord servi, « démarrage »)
  ├─ loadCommands()
  ├─ initPlayer()
  │    ├─ extractors.register(Youtubei, Spotify, SoundCloud, AppleMusic, Attachment)
  │    ├─ registerPlayerEvents()
  │    └─ preloadManager.init()
  └─ client.login()
       └─ ClientReady
            ├─ versionLabel()
            ├─ database.applyStartupChannel({ resuming })
            ├─ webServer.start(client, PORT, HOST)   (barrière levée)
            ├─ playbackStateManager.restoreAll()
            │    └─ finally : preloadManager.setSuspended(false)
            ├─ presenceManager.evaluate(guildId)   (pour chaque serveur)
            ├─ setInterval(saveState, 5000)
            └─ setInterval(presence.evaluate, 30000)
```

Le préchargement reste suspendu pendant toute la restauration : il purge du
cache toute piste absente des files, et celles-ci ne sont complètes qu'une fois
`restoreAll()` terminée. La boucle de présence qui suit rattrape les personnes
entrées dans un salon pendant ce temps — aucun événement vocal ne les signalera
après coup.

---

## Carte des dépendances

Les flèches vont du consommateur vers le fournisseur.

```
                    index.js
                       │
        ┌──────────────┼──────────────┬───────────────┐
        ▼              ▼              ▼               ▼
   commands/      audio/         web/WebServer   database/
        │              │              │               │
        └──────────────┴──────┬───────┴───────────────┘
                              ▼
                          utils/
              (logger, atomicJson, paths, duration, mediaPaths)
```

`utils/` ne dépend de rien d'autre que de `config.ts`. C'est la couche feuille :
tout peut l'importer sans risque de cycle.

**Deux cycles existent** et sont résolus par des `require()` différés à
l'intérieur des fonctions :

- `DuckingManager` → `WebServer` (pour rediffuser l'état à la détection de parole) ;
- `PlayerEvents` → `WebServer` → `wsHandler` → handlers → `PlaybackStateManager`.

Ces `require()` en ligne sont volontaires. Les déplacer en tête de fichier
provoquerait des imports circulaires non résolus.

`src/index.ts` charge lui aussi ses modules par des `require()`, pour une autre
raison : leur ordre compte (fenêtres masquées sous Windows, puis `.env`, puis
`file-type`, puis les accesseurs de `GuildQueue`), et des `import` seraient tous
remontés en tête du fichier. Ces `require()` sont typés
(`require('./x') as typeof import('./x')`).

---

## Cycle de vie d'une lecture

Exemple : un utilisateur lance une piste depuis le tableau de bord.

```
Navigateur ──WS {type:'play', data:{query}}──► wsHandler
                                                  │
                                     handlers/playbackHandlers.handlePlay
                                                  │
                              ┌───────────────────┼────────────────────┐
                              ▼                   ▼                    ▼
                    searchLocalAwareTrack   queue.connect()      queue.play()
                    (extracteurs)           (salon vocal)              │
                                                                      ▼
                                                          discord-player → FFmpeg
                                                                      │
                                                          événement 'playerStart'
                                                                      │
                              ┌───────────────────────────────────────┤
                              ▼                                       ▼
                     client.setupDucking()                  webServer.broadcastState()
                     (VolumeController + DuckingManager)              │
                                                                      ▼
                                                          Navigateur ◄──WS {type:'state'}
```

---

## PlaybackSession

discord-player expose un objet `GuildQueue` par serveur. Le projet y attachait
directement ses propres propriétés, sans encapsulation :

| Propriété | Rôle |
|---|---|
| `virtualCurrentTrack`, `virtualTracks`, `virtualHistory` | Lecteur virtuel du mode personnel |
| `virtualIsPlaying`, `virtualIsPaused`, `virtualProgressMs`, `virtualLastUpdated` | État du lecteur virtuel |
| `channelStates` | Instantané de lecture par salon vocal |
| `activeChannelId` | Salon considéré comme actif |
| `silencePlayer`, `silenceStream` | Émetteur de silence du mode personnel |
| `transitioningToEveryone`, `transitionTrack`, `transitionTargetProgress` | Bascule personnel → commun |
| `isPendingTransition`, `transitionTimeout` | Verrou anti-double-saut |
| `restorePaused`, `restoreProgress`, `restoreShouldBePaused` | Restauration au démarrage |
| `isMixFadingOut`, `mixAppliedTrackId`, `trackStartedAt` | Enchaînement type DJ |
| `absentEmptyChannel`, `frozenPositionMs`, `frozenIsPlaying` | Lecture gelée pendant que le bot est sorti d'un salon vide |
| `pauseOnNextTrack` | Mise en pause différée |

**Pourquoi c'était un problème.** Aucune de ces propriétés n'était déclarée
quelque part : leur existence se découvrait en lisant les sites d'accès. Chaque
lecture devait se prémunir (`if (!queue.virtualTracks) queue.virtualTracks = []`
— 18 occurrences). Une montée de version de discord-player introduisant un nom
identique aurait cassé le bot silencieusement.

### L'état appartient désormais au projet

[`PlaybackSession`](../../../src/audio/PlaybackSession.ts) déclare les 26
propriétés dans un `SCHEMA` unique, avec leur type et leur valeur initiale.
L'état vit dans cet objet ; la queue n'en est plus propriétaire.

```
   queue.virtualTracks
          │  accesseur installé sur GuildQueue.prototype
          ▼
   session.virtualTracks        ← PlaybackSession, possédée par le projet
```

**Association par `WeakMap`.** La session est liée à l'objet queue, non au
`guildId` : une nouvelle queue repart d'un état neuf — comportement identique à
l'avant — et l'état est libéré avec elle, sans fuite mémoire.

**Accesseurs sur le prototype.** Ils couvrent toutes les queues, quel que soit
le chemin qui les a créées, y compris celles que discord-player instancie
lui-même — hors de portée d'une interception de `queues.create()`. Les
propriétés sont **non énumérables** : elles n'apparaissent plus dans une
sérialisation accidentelle de la queue.

### Interface unifiée

La session expose des accesseurs qui masquent la distinction entre mode commun
et mode personnel :

| Méthode | Remplace |
|---|---|
| `getCurrentTrack()` | `isPersonal ? queue.virtualCurrentTrack : queue.currentTrack` |
| `getTracks()` | `isPersonal ? queue.virtualTracks : queue.tracks.toArray()` |
| `getHistory()` | `isPersonal ? queue.virtualHistory : queue.history.tracks.toArray()` |
| `getIsPlaying()` / `getIsPaused()` | branchement mode + transition |

Utilisée par `PreloadManager.getActivePreloadTracks` et
`WebServer.getPlaybackPosition`.

`isFrozen()` s'ajoute à ce branchement. Quand le bot s'est retiré d'un salon
vidé de ses humains, la file reste vivante en mémoire mais le lecteur de
discord-player a disparu avec la connexion vocale : la position ne vient plus
de lui mais de `frozenPositionMs`. Le gel exige les deux — le drapeau levé
**et** l'absence de connexion —, car le drapeau peut rester levé alors que le
bot est revenu, et répondre « gelée » figerait alors le tableau de bord sur une
position d'avant son retour pendant que le son avance.

### Migration restante

Les 375 sites d'accès existants continuent de fonctionner via les accesseurs :
la syntaxe `queue.virtualTracks` est inchangée, seul le stockage a bougé. Leur
réécriture en `session.virtualTracks`, puis le retrait des accesseurs, peut se
faire fichier par fichier — l'essentiel du bénéfice (schéma déclaré, valeurs
initiales garanties, protection contre les collisions) est déjà acquis.

---

## Points d'attention pour les modifications

**Ajouter une commande Discord** — créer un fichier dans `src/commands/`
exportant `{ data, execute }`, puis relancer `npm run deploy`. Le chargeur de
[`index.ts`](../../../src/index.ts) contient un cas particulier en dur pour
`queue.js`, qui exporte cinq commandes.

**Ajouter un message WebSocket** — voir
[05 — Tableau de bord](05-tableau-de-bord.md#ajouter-un-message).

**Ajouter un réglage persistant** — l'ajouter à `_defaults()` dans
[`Database.ts`](../../../src/database/Database.ts) ; les serveurs déjà enregistrés
héritent automatiquement de la valeur par défaut à la lecture.
