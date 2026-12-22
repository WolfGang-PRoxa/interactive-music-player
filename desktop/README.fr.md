[English](README.md) · **Français**

# Application de bureau

Le bot, empaqueté en application Windows et Linux : un installeur, une icône
dans la zone de notification, le tableau de bord dans sa propre fenêtre, et des
mises à jour qui s'installent d'elles-mêmes.

Le bot reste ce qu'il est : un serveur Node. L'application le lance, le
surveille et l'arrête, mais le tableau de bord s'ouvre toujours dans n'importe
quel navigateur — sur ce PC à `http://localhost:3000`, ou depuis un téléphone,
un autre poste, un invité, exactement comme avant.

---

## Ce qu'elle fait

|                               |                                                                                                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Aucun prérequis**           | Le bot tourne avec le Node de l'application (Electron) ; l'installeur l'apporte avec toutes ses dépendances                                                |
| **Première configuration**    | Coller le jeton suffit : il est vérifié auprès de Discord, `.env` est écrit, l'invitation préparée                                                         |
| **Ouverture immédiate**       | La fenêtre du tableau de bord paraît dès le lancement ; ce qui attend Discord le dit jusqu'à la fin du démarrage                                           |
| **Zone de notification**      | Une icône permet de rouvrir, redémarrer, éteindre. Fermer la fenêtre quitte l'application et éteint le bot ; un réglage le garde en marche, fenêtre cachée |
| **Mise à jour automatique**   | Consulte les releases au démarrage puis toutes les heures, télécharge en arrière-plan, installe à la fermeture                                             |
| **Démarrage avec la session** | Une case dans le menu de l'icône : le bot démarre en arrière-plan, sans fenêtre                                                                            |
| **Une seule instance**        | Rouvrir l'application montre celle qui tourne déjà                                                                                                         |

Il n'y a pas de fenêtre de démarrage : l'application s'ouvre directement sur le
tableau de bord. Le temps que le serveur du bot réponde, la fenêtre montre une
page d'attente ; puis le tableau de bord se charge, avec un bandeau jusqu'à la
connexion à Discord.

Une fenêtre d'état ne paraît que lorsqu'il n'y a pas de tableau de bord à
montrer : première configuration, panne, ou bot éteint. La fermer quand rien ne
tourne quitte l'application. _Quitter_, depuis l'icône, éteint le bot en
douceur — fondu, état de lecture sauvegardé — avant de fermer.

### Mises à jour

L'application se met à jour d'un bloc — fenêtre, bot et dépendances — depuis
les releases GitHub, par electron-updater. Par défaut :

| Réglage                                                    | Par défaut        |
| ---------------------------------------------------------- | ----------------- |
| Vérifier automatiquement au démarrage, puis toutes les …   | toutes les heures |
| Télécharger automatiquement (différentiel)                 | oui               |
| Installer à la fermeture de l'application                  | oui               |
| Afficher les nouveautés après une mise à jour (le journal) | oui               |

Ces réglages, _Rechercher maintenant_ et _Redémarrer pour installer_ sont dans
les paramètres généraux du tableau de bord, **seulement dans la fenêtre de
l'application** : depuis un navigateur ou un téléphone, le tableau de bord
n'affiche que la version. Le menu de l'icône propose aussi _Rechercher les mises
à jour_ et, quand une version est prête, _Redémarrer pour installer_ ; une
notification le signale. Redémarrer pour installer éteint d'abord le bot en
douceur, puis l'application s'installe en silence et se relance.

### Depuis la 0.0.7

La 0.0.7, première application de bureau (Tauri), ne savait pas se mettre à
jour : la 0.1.0 s'installe une fois à la main. Son installeur retire les
fichiers de l'ancien programme de `%LOCALAPPDATA%\Interactive Music Player\`
et leurs clés de registre, **sans jamais lancer l'ancien désinstalleur**, qui
proposait d'effacer les données. Au premier lancement, l'application :

1. copie `.env` et `data\` depuis
   `%LOCALAPPDATA%\com.wolfgangproxa.interactive-music-player\bot\` vers les
   nouveaux dossiers, vérifie chaque fichier copié, et déplace le cache, les
   fichiers envoyés et les téléchargements ; rien de ce qui existe déjà n'est
   écrasé ;
2. reprend le démarrage avec la session ;
3. supprime ce qui se reconstruit : l'ancien code, `node_modules`, les versions
   téléchargées et le Node embarqué.

L'ancien `.env` et l'ancien `data\` restent en sauvegarde jusqu'à _Supprimer
l'ancienne copie_, dans les paramètres généraux. Une copie qui échoue ne
supprime rien et se retente au lancement suivant.

---

## Fermer la fenêtre

Sur une nouvelle installation, fermer la fenêtre quitte l'application : le bot
s'éteint en douceur, fondu et état de lecture sauvegardé. Le réglage
_Fermer la fenêtre la garde dans la zone de notification_, dans les paramètres généraux, cache la fenêtre à
la place, et la musique continue. Une installation d'avant ce changement garde
le réglage qu'elle avait.

## Thème

_Selon Windows_ par défaut : la fenêtre d'état, la page d'attente et le tableau
de bord suivent le thème du système, sans redémarrer. _Clair_ et _Sombre_ se
choisissent dans les paramètres généraux du tableau de bord, qui le transmet à
l'application (`desktop.json`, clé `theme`).

---

## Installer : l'avertissement de Windows

L'installeur **n'est pas signé** : un certificat de signature de code coûte
plusieurs centaines d'euros par an, ce qui n'a pas de sens pour un projet
gratuit. Windows SmartScreen affiche donc, au premier lancement, « Windows a
protégé votre ordinateur » et un éditeur inconnu.

Pour installer quand même : **Informations complémentaires**, puis **Exécuter
quand même**. Le navigateur peut aussi demander de confirmer le téléchargement
(_Conserver_). Les mises à jour s'installent ensuite en silence.

Sous Linux, l'AppImage doit seulement être rendue exécutable (`chmod +x`, ou
_Propriétés → Autoriser l'exécution_). Selon la distribution, la zone de
notification demande l'extension _AppIndicator_ (GNOME) et l'AppImage la
bibliothèque `libfuse2`.

Chaque fichier est produit par le workflow public
[`.github/workflows/desktop.yml`](../.github/workflows/desktop.yml), à partir
du code de ce dépôt : chaque fichier joint à une release renvoie au run qui l'a
produit, dans l'onglet _Actions_.

---

## Où sont les fichiers

| Quoi                                                                | Windows                                             |
| ------------------------------------------------------------------- | --------------------------------------------------- |
| Le programme (remplacé à chaque mise à jour)                        | `%LOCALAPPDATA%\Programs\interactive-music-player\` |
| `.env`, playlists, réglages, sessions, `logs\`                      | `%APPDATA%\Interactive Music Player\`               |
| Réglages de l'application (mises à jour, fenêtre)                   | `%APPDATA%\Interactive Music Player\desktop.json`   |
| Cache de préchargement, fichiers envoyés, téléchargements, Chromium | `%LOCALAPPDATA%\Interactive Music Player\`          |

Sous Linux : `~/.config/Interactive Music Player/` et
`~/.local/share/Interactive Music Player/`. Rien ne va dans _Documents_, et une
mise à jour ne touche jamais aux données.

Le journal, `logs\interactive-music-player.log`, est commun à l'application et
au bot : trois fichiers d'environ 1 Mo en rotation, la date, le niveau et la
version sur chaque ligne, aucun jeton ni mot de passe. « Ouvrir le journal » est
dans le menu de l'icône, sur les écrans de panne et dans les réglages du tableau
de bord, à côté de « Signaler un problème ».

Les paramètres généraux du tableau de bord ouvrent le dossier des données et le
dossier des fichiers (imports, téléchargements, cache), et déplacent le dossier
des fichiers : « Déplacer… » choisit la nouvelle place, et les fichiers y vont au
prochain démarrage du bot (copiés et vérifiés d'abord s'il s'agit d'un autre
disque ; rien n'est supprimé si quoi que ce soit échoue).

### Le bot livré, et lui seul

L'application ne lance que le bot qu'elle apporte. Jusqu'à la 0.5.0, elle savait
aussi lancer une copie du code (_Utiliser une installation existante…_). Ce
choix n'existe plus : au premier lancement, `.env`, `data/` et les fichiers
d'une telle copie sont repris dans les dossiers de l'application, chaque fichier
vérifié, et le dossier d'origine reste intact. Si des données de l'application
existaient déjà, elles sont mises de côté dans `before-adoption-…`, à côté.

### Un bot qui tourne déjà

Si un bot répond déjà sur le port du tableau de bord — lancé depuis un
terminal, par exemple —, l'application s'y rattache sans en lancer un second,
et ouvre son tableau de bord ; le redémarrer ou l'éteindre reste dans le menu de
l'icône.

---

## Construire

L'installeur Windows se construit sous Windows, l'AppImage sous Ubuntu, par le
workflow [`.github/workflows/desktop.yml`](../.github/workflows/desktop.yml) :
à chaque changement de `desktop/` poussé sur `main`, et à la demande depuis
l'onglet _Actions_. Le lancer à la main en remplissant _release_ (`v0.1.0`…)
publie aussi la release, avec les notes de `.github/releases/<tag>.md`,
`latest.yml` et `latest-linux.yml` pour les mises à jour, et un fichier
`SHA256SUMS.txt`.

En local, avec Node 24 :

```bash
cd desktop
npm ci
npm run dist:win      # Windows : types, tests, construction, bot, installeur NSIS → dist/
npm run dist:linux    # Linux : la même chose, AppImage → dist/
```

`npm run stage` prépare le bot livré dans `desktop/.bot/` : son code suivi par
Git et ses dépendances de production. Il tourne sur la plateforme visée : npm y
télécharge les binaires propres à chacune (FFmpeg, yt-dlp, chiffrement DAVE).

### Développer

```bash
cd desktop
npm ci
npm run dev           # l'application, rechargée à chaque changement
npm test              # vitest
npm run typecheck
```

En développement, l'application lance le dépôt lui-même, avec le Node de la
machine, et le tableau de bord affiche « DEV » pour ne pas le confondre avec
l'application installée. `IMP_BOT_ROOT` désigne un autre dossier de bot. Les
mises à jour et les reprises de données ne concernent que l'application
installée.

---

## Comment elle est faite

```
desktop/
├── electron-builder.yml    Installeur, AppImage, fichiers de la release
├── build/                  Icônes, installer.nsh (ménage de la 0.0.7)
├── scripts/stage-bot.js    Prépare le bot livré
├── src/
│   ├── main/
│   │   ├── index.ts        Fenêtres, icône, IPC, mises à jour et pont du tableau de bord
│   │   ├── supervisor.ts   Vie du bot : préparation, lancement, surveillance, arrêt
│   │   ├── botLayout.ts    Quel dossier de bot, quel Node, quel environnement
│   │   ├── updater.ts      Vérification, téléchargement, installation
│   │   ├── migration.ts    Reprise des données de la 0.0.7
│   │   ├── cloneAdoption.ts Reprise des données d'une copie du code
│   │   ├── settings.ts     desktop.json
│   │   ├── paths.ts        Dossiers des données légères et lourdes
│   │   ├── endpoint.ts     Port, adresse et commandes du tableau de bord
│   │   ├── discord.ts      Vérification du jeton, invitation
│   │   ├── envFile.ts      Lecture et écriture de .env
│   │   ├── autostart.ts    Démarrage avec la session
│   │   └── tray.ts         Icône et menu de la zone de notification
│   ├── preload/            Ponts de la fenêtre d'état et de la fenêtre principale
│   ├── renderer/           Fenêtre d'état et page d'attente
│   └── shared/view.ts      L'instantané que dessine la fenêtre d'état
└── tests/                  vitest
```

La fenêtre d'état ne décide de rien : l'application lui envoie un instantané
complet à chaque changement, et elle renvoie l'identifiant du bouton cliqué. Le
tableau de bord est chargé depuis le serveur du bot ; les seules commandes de
l'application qu'il atteint sont les réglages des mises à jour
(`window.impDesktop`), et l'application n'y répond que pour le tableau de bord
qu'elle a chargé elle-même.

### Le contrat avec le bot

L'application pose ces variables dans l'environnement du bot :

- `AUTO_OPEN_DASHBOARD=false` — le tableau de bord s'ouvre dans l'application,
  pas dans un onglet ;
- `IMP_SUPERVISOR=desktop` — pour redémarrer, le bot sort avec le code 75 et
  l'application le relance avec `IMP_RESTART=1`. Voir
  [`src/utils/supervisor.js`](../src/utils/supervisor.js) ;
- `IMP_PACKAGED=1` — une version publiée, affichée comme telle dans le tableau
  de bord ;
- `IMP_HEAVY_DIR` — le dossier du cache, des fichiers envoyés et des
  téléchargements ;
- `ELECTRON_RUN_AS_NODE=1` — l'exécutable de l'application se comporte en Node.

Le bot tourne dans le dossier des données légères, où il trouve `.env` et
`data/`. Le reste passe par le port qui s'ouvre dès le démarrage du processus du
bot (avant Discord), `/api/clients` pour l'adresse du tableau de bord, et la
WebSocket pour `shutdownBot`.
