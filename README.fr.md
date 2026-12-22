[English](README.md) · **Français**

# Interactive Music Player

Bot Discord de musique avec **atténuation automatique du volume à la parole**
(_ducking_) et **tableau de bord web temps réel**.

La musique baisse dès qu'une personne prend la parole dans le salon vocal, puis
remonte progressivement une fois le silence revenu — sans intervention, sans
latence perceptible.

```
┌─────────────────────────────────────────────────────────────┐
│  ♪ Musique à 70 %                                           │
│  ─────────────────────────────────────────────              │
│                    🗣  quelqu'un parle                      │
│  ♪ Musique à 14 %  ╲___________________╱   ← fondu 200 ms   │
│                          800 ms de silence                  │
└─────────────────────────────────────────────────────────────┘
```

---

## En bref

|                                |                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| **Ducking configurable**       | Niveau, délai de garde et durée de fondu réglables ; exclusion possible par participant       |
| **Tableau de bord temps réel** | Contrôle complet, file d'attente en glisser-déposer, playlists, journaux, statistiques        |
| **Deux modes de diffusion**    | Dans le salon vocal, ou dans votre navigateur sans déranger le serveur                        |
| **Sources multiples**          | YouTube, Spotify, SoundCloud, Apple Music, fichiers et dossiers locaux                        |
| **Préchargement**              | Les pistes à venir sont mises en cache : démarrage instantané, résistance aux coupures réseau |
| **Reprise après redémarrage**  | Le bot repart sur la piste interrompue, à sa position exacte                                  |
| **Vitesse et enchaînement**    | 0,20× à 3,05× ; fondu enchaîné entre pistes, par volume ou avec effet                         |
| **Niveau sonore (LUFS)**       | Sonie mesurée par piste, réglable au décibel près, et synchronisable sur une cible commune    |
| **Aucune dépendance externe**  | Ni base de données, ni build, ni FFmpeg à installer                                           |
| **Compte et synchronisation**  | Connexion GitHub ou Google facultative : playlists et réglages vous suivent sur chaque PC     |

---

## Documentation

| Pour                                  | Document                                                   |
| ------------------------------------- | ---------------------------------------------------------- |
| Utiliser le bot et le tableau de bord | **[Guide utilisateur](docs/fr/GUIDE.md)**                  |
| Comprendre ou modifier le code        | **[Documentation technique](docs/fr/technique/README.md)** |

La documentation technique couvre l'[architecture](docs/fr/technique/01-architecture.md),
la [chaîne audio](docs/fr/technique/02-lecture-audio.md), le
[ducking](docs/fr/technique/03-ducking.md), les
[modes de diffusion](docs/fr/technique/04-diffusion.md), le
[tableau de bord](docs/fr/technique/05-tableau-de-bord.md), la
[persistance](docs/fr/technique/06-persistance.md), la
[sécurité](docs/fr/technique/07-securite.md), la
[journalisation](docs/fr/technique/08-journalisation.md) et la
[configuration](docs/fr/technique/09-configuration.md).

---

## Application de bureau _(Windows, Linux)_

Le plus simple : **l'installeur**. Il apporte le bot et ses dépendances —
aucun prérequis, le bot tourne avec le Node de l'application —, puis
l'application guide la première configuration, garde le bot dans la zone de
notification et ouvre le tableau de bord dans sa propre fenêtre. Elle **se met
ensuite à jour toute seule** depuis les releases. Le tableau de bord reste
accessible dans n'importe quel navigateur, comme avant.

Tout est joint aux [releases](https://github.com/WolfGang-PRoxa/interactive-music-player/releases) :

| Système                    | Fichier                                                    |
| -------------------------- | ---------------------------------------------------------- |
| Windows 10 et 11           | `…-setup.exe`, l'installeur                                |
| Linux (toute distribution) | `…-x86_64.AppImage` : le rendre exécutable, puis le lancer |

Chaque fichier est produit par le workflow _Application de bureau_, et
`SHA256SUMS.txt` donne son empreinte. Tout le détail est dans
[desktop/README.fr.md](desktop/README.fr.md).

> **L'installeur n'est pas signé.** Windows SmartScreen affiche « Windows a
> protégé votre ordinateur » au premier lancement : cliquez sur
> **Informations complémentaires**, puis **Exécuter quand même**. Voir
> [pourquoi](desktop/README.fr.md#installer--lavertissement-de-windows).

---

## Premier lancement

L'application vous guide : elle ne démarre rien tant que le bot n'a pas sa
propre application Discord, que personne ne peut créer à votre place.

1. Sur le [portail développeur](https://discord.com/developers/applications),
   que l'application ouvre pour vous, créez une application (**New
   Application**), puis onglet **Bot** → **Reset Token** → **Copy**.
2. Collez le jeton dans l'application. Il est vérifié auprès de Discord,
   l'identifiant en est déduit, et la configuration est écrite.
3. Cliquez sur _Inviter_ pour ajouter le bot à votre serveur, permissions déjà
   cochées.

Si Discord venait à refuser le jeton enregistré, l'application propose de
refaire cette configuration.

> **Aucune intention privilégiée n'est requise.** Le bot n'utilise que
> `Guilds`, `GuildVoiceStates` et `GuildMessages`, toutes trois non
> privilégiées. Il est inutile d'activer _Presence_, _Server Members_ ou
> _Message Content_.

Le reste est facultatif : le port, l'exposition réseau, les dossiers de musique
locaux et la journalisation se règlent dans **Paramètres → Configuration du
bot**, ou à la main dans `.env`. Voir la
[référence complète des variables](docs/fr/technique/09-configuration.md#variables-denvironnement).

Le tableau de bord s'ouvre dans la fenêtre de l'application. Il n'écoute que sur
la machine locale, et un **jeton d'accès** le protège ; pour l'ouvrir depuis un
téléphone ou un autre poste, voir
[Accès au tableau de bord](docs/fr/GUIDE.md#accès-au-tableau-de-bord).

### Raccourcis clavier

| Raccourci                                | Effet                                                     |
| ---------------------------------------- | --------------------------------------------------------- |
| `Ctrl` + `,`                             | Ouvrir ou fermer les paramètres                           |
| `F1`                                     | Ouvrir ou fermer la documentation                         |
| `Ctrl` + `F`                             | Aller au champ de recherche _(application)_               |
| `Ctrl` + `W`                             | Fermer la fenêtre _(application)_                         |
| `Ctrl` + `=`, `Ctrl` + `-`, `Ctrl` + `0` | Agrandir, réduire ou rétablir l'interface _(application)_ |

La liste complète, touches de la vidéo comprises, est dans les paramètres.

---

## Mise à jour

**Application de bureau** : elle se met à jour toute seule. Elle consulte les
[releases](https://github.com/WolfGang-PRoxa/interactive-music-player/releases)
au démarrage puis toutes les heures, télécharge la nouvelle version en
arrière-plan et l'installe à sa fermeture — ou tout de suite avec **Redémarrer
pour installer**, dans le menu de l'icône ou dans les paramètres généraux du
tableau de bord, où chaque option se règle. `.env`, playlists, réglages et
journaux sont conservés : une mise à jour remplace l'application, jamais les
données.

Depuis la 0.0.7 (la première application de bureau, qui ne savait pas se mettre
à jour) : installez la 0.1.0 une fois à la main. Elle retire l'ancien programme
et reprend ses données au premier lancement ; l'ancienne copie reste en
sauvegarde jusqu'à ce que vous la supprimiez depuis les paramètres généraux.

---

## Où sont les données

| Quoi                                                           | Application de bureau (Windows)                   |
| -------------------------------------------------------------- | ------------------------------------------------- |
| Configuration (`.env`)                                         | `%APPDATA%\Interactive Music Player\`             |
| Réglages, état de lecture, playlists, jeton du tableau de bord | `%APPDATA%\Interactive Music Player\data\`        |
| Journal (`interactive-music-player.log`, en rotation)          | `%APPDATA%\Interactive Music Player\logs\`        |
| Cache de préchargement, fichiers envoyés, téléchargements      | `%LOCALAPPDATA%\Interactive Music Player\`        |
| Réglages de l'application (mises à jour, fenêtre)              | `%APPDATA%\Interactive Music Player\desktop.json` |

Sous Linux, l'application de bureau utilise `~/.config/Interactive Music Player/`
et `~/.local/share/Interactive Music Player/`. Le programme vit à part
(`%LOCALAPPDATA%\Programs\interactive-music-player\` sous Windows) et chaque
mise à jour le remplace. Rien de tout cela n'est versionné, et rien ne quitte la
machine.

Dans la fenêtre de l'application, les paramètres généraux du tableau de bord
ouvrent les deux dossiers, et déplacent le dossier des fichiers (imports,
téléchargements, cache) ailleurs, sur un autre disque par exemple : le
déplacement se fait au prochain démarrage du bot, et les playlists retrouvent
leurs imports à leur nouvelle place.

### Compte et synchronisation

La connexion est facultative. Dans les paramètres du tableau de bord,
**Compte et synchronisation** connecte le bot avec un compte GitHub ou Google
(les deux peuvent mener au même compte), par le service de l'auteur,
`imp.romainpiau.dev`. Les playlists, les réglages par piste (qualité, sonie
mesurée) et les réglages d'écoute de chaque serveur Discord vous suivent alors
sur chaque PC connecté à ce compte. Les fichiers importés restent sur le PC qui
les a reçus : sur un autre PC, leurs pistes s'affichent « fichier sur un autre
PC ». Le jeton du bot, le propriétaire, les invités et leurs droits ne quittent
jamais la machine. La clé de l'ordinateur est gardée dans
`data/sync-account.json`. Détails :
[Confidentialité](CONFIDENTIALITE.md#le-service-de-compte-facultatif) et
[`cloudflare/`](cloudflare/README.fr.md), le code du service.

---

## Commandes

| Commande                                      | Action                               |
| --------------------------------------------- | ------------------------------------ |
| `/play query:<recherche, URL ou chemin>`      | Lance ou met en file une piste       |
| `/playlist path:<dossier> [shuffle]`          | Charge un dossier local entier       |
| `/queue [page]`                               | Affiche la file d'attente            |
| `/pause` `/resume` `/skip` `/stop`            | Contrôle de la lecture               |
| `/nowplaying`                                 | Piste en cours et progression        |
| `/volume level:<0-100>`                       | Volume de référence                  |
| `/ducking toggle\|level\|delay\|fade\|status` | Réglages du ducking                  |
| `/broadcast mode:<everyone\|personal>`        | Mode de diffusion _(administrateur)_ |

Détail et exemples dans le [guide utilisateur](docs/fr/GUIDE.md#référence-complète-des-commandes-discord).

---

## Structure

```
src/
├── index.ts          Point d'entrée : client Discord, lecteur, arrêt propre
├── config.ts         Constantes et valeurs par défaut
├── audio/            Ducking, volume, événements du lecteur, préchargement
├── broadcast/        Modes de diffusion, salons personnels
├── commands/         Commandes slash
├── database/         Réglages et état de lecture
├── types/            Types partagés entre modules
├── utils/            Journalisation, JSON atomique, chemins, durées
└── web/              Serveur HTTP + WebSocket, API, tableau de bord

tools/                Relais de connexion Discord, script d'installation des dépendances
cloudflare/           Service de compte et de synchronisation (Worker Cloudflare, imp.romainpiau.dev)
data/                 Créé à l'exécution, non versionné
docs/<langue>/        Guide utilisateur et documentation technique (fr, en, es, de)
```

Arborescence détaillée et carte des dépendances :
[01 — Architecture](docs/fr/technique/01-architecture.md#arborescence).

---

## Développement

Ces commandes servent à travailler sur le code. Pour se servir du bot, seul
l'installeur est proposé.

| Commande               | Effet                                                                           |
| ---------------------- | ------------------------------------------------------------------------------- |
| `npm install`          | Installe les dépendances (FFmpeg et yt-dlp compris)                             |
| `npm start`            | Démarre le bot                                                                  |
| `npm run dev`          | Démarre avec redémarrage au changement de fichier                               |
| `npm run deploy`       | Enregistre les commandes slash auprès de Discord                                |
| `npm test`             | Lance tous les tests automatisés                                                |
| `npm run test:layout`  | Ouvre le tableau de bord dans un navigateur, de 390 à 2560 px de large          |
| `npm run check`        | Vérifie la mise en forme (Prettier), le code (ESLint) et les types (TypeScript) |
| `npm run format`       | Met en forme tout le projet avec Prettier                                       |
| `npm run lint`         | Lance ESLint seul                                                               |
| `npm run update-ytdlp` | Met à jour yt-dlp                                                               |

L'intégration continue lance `npm run check`, `npm test` et
`npm run test:layout` à chaque push. Le
dernier étage du test de fumée démarre le vrai bot : il demande un
`DISCORD_TOKEN` dans `.env` et se signale comme ignoré sans lui.

L'application de bureau a sa propre section
[Construire](desktop/README.fr.md#construire). L'historique des versions est dans
[CHANGELOG.fr.md](CHANGELOG.fr.md).

---

## Dépannage

**Les commandes n'apparaissent pas sur Discord**
Redémarrez le bot, et vérifiez qu'il a été invité avec la portée `applications.commands`. Sans `GUILD_ID`, la propagation globale peut
prendre une heure.

**Le bot ne rejoint pas le salon vocal**
Vérifiez les permissions _Connect_ et _Speak_ sur le salon, et que vous y êtes
vous-même connecté au moment de la commande.

**Le ducking ne réagit pas**
Une piste doit être en cours de lecture — le ducking est mis en place au
démarrage d'une piste, pas à la connexion. Vérifiez ensuite `/ducking status` et
que le participant n'est pas exclu de la détection depuis le tableau de bord.
Voir le [guide de diagnostic](docs/fr/technique/03-ducking.md#diagnostic).

**Le lecteur du navigateur refuse mes fichiers locaux**
Seuls les fichiers des dossiers du bot ou déclarés dans `MEDIA_ROOTS` sont
diffusés. Voir [Sécurité — restriction des chemins](docs/fr/technique/07-securite.md#restriction-des-chemins).

---

## Licence et conditions

Le code est publié sous licence **[MIT](LICENSE)**.

Le bot est **auto-hébergé** : chaque personne crée sa propre application Discord
et fait tourner sa propre instance, sur sa propre machine. Aucune donnée ne
remonte à l'auteur — pas de télémétrie, pas de statistiques, pas de serveur
central. Aucun audio n'est enregistré : le ducking ne lit que l'événement
« untel parle », jamais ce qui est dit.

| Document                     | Français                                     | English                      |
| ---------------------------- | -------------------------------------------- | ---------------------------- |
| Conditions d'utilisation     | **[CONDITIONS.md](CONDITIONS.md)**           | **[TERMS.md](TERMS.md)**     |
| Politique de confidentialité | **[CONFIDENTIALITE.md](CONFIDENTIALITE.md)** | **[PRIVACY.md](PRIVACY.md)** |
