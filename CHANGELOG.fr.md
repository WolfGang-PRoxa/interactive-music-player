# Journal des modifications

Toutes les évolutions notables d'Interactive Music Player, de la plus récente à
la plus ancienne. Le format suit Keep a Changelog, et les versions suivent le
versionnage sémantique. Avant la version 0.0.1, les changements étaient notés
au jour de leur livraison : ces entrées gardent leur date et leur titre.

<!--
    Format — lu par src/web/changelog.ts, affiché par src/web/client/changelog.ts.

    ## [Unreleased]
    ## [X.Y.Z] - AAAA-MM-JJ
    Une phrase de résumé, facultative.
    ### Ajouts | Améliorations | Corrections | Suppressions | Dépréciations | Sécurité
    - Un changement par ligne.

    Les entrées d'avant la 0.0.1 gardent leur ancien titre, `## AAAA-MM-JJ — Titre`.
    Ce fichier est la traduction de CHANGELOG.md : mêmes versions, même nombre
    d'entrées dans chaque rubrique. Les autres langues du tableau de bord
    retombent sur l'anglais : voir REFERENCE_LANG dans src/web/changelog.ts.
-->

## [0.6.1] - 2026-12-23

Le tableau de bord réécrit en TypeScript, sans aucun changement visible.

### Améliorations

- Le tableau de bord est désormais écrit en TypeScript, comme le bot, et vérifié comme tel avant chaque version. Rien ne change à l'écran ni dans les commandes.
- Le tableau de bord se charge en 31 fichiers au lieu de 82.

## [0.6.0] - 2026-12-22

Le thème suit Windows, le tableau de bord s'adapte à la taille de la fenêtre, et des raccourcis clavier communs.

### Ajouts

- Le thème « Selon Windows », dans les paramètres généraux : l'application suit le thème clair ou sombre de Windows, sans redémarrer. C'est le choix par défaut ; un thème déjà choisi est gardé, et « Clair » et « Sombre » restent possibles.
- Des raccourcis clavier communs : `Ctrl` + `,` pour les paramètres, `F1` pour la documentation, `Ctrl` + `F` pour le champ de recherche (dans l'application). La liste complète est dans les paramètres.

### Améliorations

- Les paramètres et le partage du contrôle prennent toute la largeur de la fenêtre, rangés en colonnes selon la place.
- Le thème clair est plus lisible : champs de saisie, curseurs, bandeau de démarrage et cadres vides.
- Sur une nouvelle installation, fermer la fenêtre quitte l'application et éteint le bot. Le réglage qui la garde dans la zone de notification reste disponible, et une installation existante garde le sien.
- L'application ne lance plus que le bot qu'elle apporte. Les données d'une installation qui utilisait une copie du code sont reprises au premier lancement ; le dossier d'origine reste intact.

### Corrections

- Les boîtes du tableau de bord ne coupent plus leur contenu : dans une fenêtre étroite, « Ajouter un fichier » cachait la destination et la qualité. La disposition enregistrée ne change pas.
- Dans une fenêtre étroite, les boutons de l'en-tête passent à la ligne au lieu de sortir de l'écran.
- `Ctrl` + `0` et `Ctrl` + `F` ne sont plus pris pour les touches `0` et `F` de la vidéo.

### Suppressions

- Les lanceurs Windows `Start bot.vbs` et `Create shortcut.vbs`, remplacés par l'application. Un raccourci créé avec l'ancien assistant ne marche plus.
- « Utiliser une installation existante », dans la première configuration.

## [0.5.0] - 2026-12-19

Le bot réécrit en TypeScript, et deux corrections : les réglages des files de nouveau appliqués, les commandes slash réservées aux serveurs.

### Améliorations

- Le bot est désormais écrit en TypeScript, et vérifié comme tel avant chaque version. Aucun changement de comportement : tout fonctionne comme avant.
- Les noms dans le code du bot sont désormais tous en anglais.

### Corrections

- Une file créée par le bot (à la reprise après un redémarrage, en lançant la lecture depuis le tableau de bord, en important un fichier ou avec `/play`) reçoit de nouveau les réglages prévus pour elle (volume de départ, bot non sourd, maintien dans un salon vide) : discord-player les ignorait.
- Les commandes slash ne sont proposées que sur les serveurs. Tapées en message privé au bot, elles échouaient avec une erreur générique.

## [0.4.0] - 2026-12-13

Des raccourcis sur le Bureau et dans le menu Démarrer, ajoutés ou retirés depuis les réglages de l'application.

### Ajouts

- Dans les réglages de l'application de bureau, un raccourci sur le Bureau et un dans le menu Démarrer (le menu des applications sous Linux) s'ajoutent ou se retirent. Une mise à jour ne remet pas un raccourci supprimé : ce réglage le remet, et répare celui qui ouvre une ancienne copie de l'application.

## [0.3.1] - 2026-12-12

Un démarrage bien plus rapide : sur un PC qui vient d'être allumé, le bot est prêt en moins d'une seconde au lieu d'environ 11.

### Améliorations

- Le bot démarre plus vite : il ne charge plus jsdom (environ 650 fichiers dont il ne se servait pas), et il garde le lecteur de YouTube sur le disque au lieu de le retélécharger et de le réanalyser à chaque lancement (environ 0,6 s, pendant lesquelles le tableau de bord ne répondait pas).
- Le journal note l'heure à la milliseconde, ainsi que les moments où le bot est connecté à Discord, où son lecteur est prêt et où la lecture est reprise : ce qui ralentit un démarrage s'y voit.
- Le bot installé est regroupé en un seul fichier à la construction de l'appli (le code source ne change pas) : il lit environ 20 fichiers au démarrage au lieu d'environ 1 600, que Windows n'a plus à analyser un par un. Sur un PC qui vient d'être allumé, le lecteur est prêt en 0,7 s au lieu de 10,9 s.
- Pendant un téléchargement, le tableau de bord ne reçoit plus que sa progression, au lieu de tout son état avec chaque playlist (1,5 Mo pour 3 000 pistes, jusqu'à 7 fois par seconde et par onglet) : plus léger pour le bot, et pour les invités qui ouvrent le tableau de bord de l'extérieur.

### Corrections

- L'icône de l'application de bureau occupe son carré comme celles des autres applis : elle paraissait plus petite qu'elles dans la barre des tâches.

## [0.3.0] - 2026-12-12

Un compte GitHub ou Google facultatif qui synchronise playlists et réglages entre PC, et un bouton de don que son propriétaire peut cacher.

### Ajouts

- Un compte facultatif : dans les paramètres du tableau de bord, « Compte et synchronisation » connecte le bot avec GitHub ou Google (les deux peuvent mener au même compte), et les playlists, les réglages par piste et les réglages d'écoute de chaque serveur vous suivent sur chaque PC connecté à ce compte. Les fichiers importés restent sur leur PC ; ailleurs, leurs pistes s'affichent estompées, « fichier sur un autre PC ».
- Le service de compte et de synchronisation, `imp.romainpiau.dev`, avec son code dans `cloudflare/` (Worker Cloudflare, R2, D1) et sa propre page de confidentialité.
- Quand le propriétaire des applications est connecté avec son compte GitHub, un réglage « Soutien » cache le bouton Buy Me a Coffee dans sa propre vue, pour toutes ses applications du PC. Les invités le voient toujours.

### Améliorations

- La politique de confidentialité décrit le service de compte facultatif et ce qu'il garde.

## [0.2.0] - 2026-12-11

Un seul journal pour toute l'application, des erreurs qui disent quoi faire, et un dossier des fichiers qui se déplace.

### Ajouts

- « Signaler un problème », dans les réglages du tableau de bord et sur les écrans de panne de l'application de bureau, ouvre la page « New issue » du dépôt déjà remplie avec la version, le système et, pour le propriétaire, les dernières lignes du journal.
- Dans la fenêtre de l'application, les paramètres généraux du tableau de bord ouvrent le dossier des données (`.env`, playlists, journal) et le dossier des fichiers (imports, téléchargements, cache), et déplacent le dossier des fichiers ailleurs : le déplacement se fait au prochain démarrage du bot, vérifie chaque fichier copié, et ne supprime rien si quoi que ce soit échoue.
- Les playlists, la file et la lecture sauvegardée retrouvent leurs imports après un déplacement du dossier des fichiers.

### Améliorations

- Le journal suit le standard des applications de l'auteur : un seul fichier, `logs\interactive-music-player.log` dans le dossier des données, trois fichiers d'environ 1 Mo en rotation, la date, le niveau et la version sur chaque ligne. L'application de bureau et le bot écrivent dans le même fichier, erreurs de l'application et sortie brute du bot comprises.
- Les jetons, mots de passe et clés n'atteignent jamais le journal ni le terminal du tableau de bord, et le dossier personnel s'écrit `%USERPROFILE%`.
- Les notifications d'erreur sont traduites et disent quoi faire au lieu d'afficher un message technique. Pour un vrai échec, le bouton de copie copie les détails, et la notification propose « Ouvrir le journal » dans la fenêtre de l'application, « Signaler un problème » ailleurs.
- Les erreurs non prévues du processus principal et des fenêtres de l'application de bureau sont écrites dans le journal, avec une notification au lieu d'une boîte de dialogue technique. « Ouvrir les journaux » devient « Ouvrir le journal » et ouvre le fichier lui-même.

### Suppressions

- Le réglage « Journaux conservés » (`LOG_RETENTION`), et les fichiers d'un journal par démarrage des versions précédentes, supprimés au premier lancement.

## [0.1.0] - 2026-11-28

L'application de bureau passe à Electron et se met à jour toute seule ; le menu des versions du tableau de bord disparaît.

### Ajouts

- L'application de bureau se met à jour toute seule depuis les releases GitHub : elle vérifie au démarrage puis toutes les heures, télécharge en arrière-plan et installe à sa fermeture. Une notification dit quand une version est prête, et « Redémarrer pour installer », dans le menu de l'icône ou le tableau de bord, l'installe aussitôt après avoir éteint le bot en douceur.
- Dans la fenêtre de l'application, les paramètres généraux du tableau de bord montrent un bloc « Mises à jour de l'application » : l'état, « Rechercher maintenant », chaque option de mise à jour, et si fermer la fenêtre garde l'application dans la zone de notification. Depuis un navigateur ou un téléphone, seule la version s'affiche.
- Après une mise à jour, le tableau de bord ouvre une fois son journal des modifications, sur les nouveautés. Cela se désactive.
- À son premier lancement, l'application reprend les données de la 0.0.7 (`.env`, playlists, réglages, cache, fichiers envoyés), le dossier choisi dans son assistant et le démarrage avec la session. Chaque fichier copié est vérifié avant toute suppression, et l'ancienne copie reste en sauvegarde jusqu'à « Supprimer l'ancienne copie », dans les paramètres généraux.

### Améliorations

- L'application de bureau est reconstruite sur Electron, en TypeScript. Le bot tourne avec le Node de l'application : plus de Node à télécharger à part, et rien à décompresser au premier lancement.
- Les données de l'application de bureau suivent le standard des applications de l'auteur : `.env`, playlists, réglages et journaux dans `%APPDATA%\Interactive Music Player`, le cache, les fichiers envoyés et les téléchargements dans `%LOCALAPPDATA%\Interactive Music Player`, le programme dans `%LOCALAPPDATA%\Programs\interactive-music-player`. Rien ne va dans Documents.
- Le bot démarre plus vite : le serveur du tableau de bord s'ouvre en deux fois moins de temps environ, avant le chargement des bibliothèques YouTube, et le lecteur se prépare pendant la connexion à Discord.
- L'installeur retire le programme de la 0.0.7 sans lancer son désinstalleur, qui proposait d'effacer les données que la nouvelle version reprend.

### Suppressions

- Le menu des versions du tableau de bord, et avec lui le retour à une version précédente : l'application se met désormais à jour d'un bloc, d'une release à la suivante.
- Le paquet `.deb` pour Linux : les mises à jour n'auraient pu l'installer qu'en demandant le mot de passe administrateur à chaque fois. L'AppImage reste, et se met à jour sans rien demander.

## [0.0.7] - 2026-11-28

Le menu des versions ne montre plus deux fois la release installée, et la désinstallation arrête d'abord l'application.

### Corrections

- Le menu des versions ne liste plus deux fois la release installée par l'application de bureau : elle était proposée au téléchargement à côté de « installée avec l'application », et la choisir en aurait installé une seconde copie.
- Désinstaller l'application de bureau, ou la mettre à jour avec un nouvel installeur, arrête d'abord l'application et son bot : une application restée dans la zone de notification faisait échouer la désinstallation (« Impossible de désinstaller le programme ! »). Effet à partir de la prochaine mise à jour.

## [0.0.6] - 2026-11-28

Les liens de l'application de bureau ouvrent vraiment le navigateur, et le bot qu'elle installe n'est plus affiché comme « DEV ».

### Corrections

- Dans l'application de bureau, les boutons GitHub et Buy Me a Coffee, et les autres liens qui s'ouvrent ailleurs, ouvrent vraiment le navigateur : le script de clic du greffon opener les interceptait d'abord et demandait une permission que le tableau de bord n'a pas, si bien que le clic était perdu. Le contournement de la 0.0.5, qui ne traitait pas cette cause, est retiré.
- Le tableau de bord n'appelle plus « DEV » le bot installé par l'application de bureau : il le montre par sa version, « v0.0.5 — installée avec l'application » dans le menu des versions. « DEV » reste réservé à un clone du dépôt.

## [0.0.5] - 2026-11-27

Les boutons GitHub et Buy Me a Coffee de l'application de bureau ouvrent de nouveau le navigateur.

### Corrections

- Dans l'application de bureau, les boutons GitHub et Buy Me a Coffee, et les autres liens qui s'ouvrent ailleurs (issue, portail Discord), ouvrent de nouveau le navigateur : ils ne dépendent plus de la seule demande de nouvel onglet de la webview, qui n'ouvrait rien sous Windows.

## [0.0.4] - 2026-11-24

La nouvelle icône de l'application de bureau s'affiche dès la mise à jour.

### Corrections

- Après une mise à jour de l'application de bureau, Windows affiche aussitôt sa nouvelle icône sur le raccourci du bureau, la barre des tâches et le menu Démarrer, au lieu de l'icône de la version précédente gardée en cache.
- Le journal des modifications du tableau de bord ne marque que la version la plus récente comme dernière livraison, même quand deux versions sortent le même jour.

## [0.0.3] - 2026-11-24

L'application de bureau s'ouvre aussitôt, sur la dernière version installée.

### Ajouts

- `npm run check` vérifie la mise en forme avec Prettier et le code avec ESLint, et l'intégration continue le lance avec les tests à chaque push.

### Améliorations

- L'application de bureau n'a plus de fenêtre de lancement : elle s'ouvre directement sur le tableau de bord, chargé en une ou deux secondes. Tant que le bot n'est pas connecté à Discord, un bandeau le dit, et la lecture, les files et les salons attendent la fin du démarrage.
- Le README et le journal des modifications sont écrits en anglais, avec leur traduction française à côté : `README.fr.md` et `CHANGELOG.fr.md`. Le journal passe à la racine du projet, au format Keep a Changelog.

### Corrections

- « Jouer maintenant » en mode personnel n'échoue plus quand la piste choisie arrive sans sa durée en millisecondes.
- L'application de bureau démarre toujours la version installée la plus récente : une version installée depuis le tableau de bord ne cède plus la place, au lancement suivant, à celle qu'a déployée l'installeur (affichée « dev »).

## [0.0.2] - 2026-11-21

L'application de bureau, propre et à soi.

### Corrections

- Depuis l'ordinateur du bot, le jeton suffit à être propriétaire, même une fois la connexion Discord configurée : l'application ne vous traite plus en invité, et Quitter ou Redémarrer depuis l'icône fonctionnent de nouveau.
- Les liens externes du tableau de bord (GitHub, Buy Me a Coffee, documentation, portail Discord) s'ouvrent dans le navigateur au lieu de ne rien faire dans la fenêtre de l'application.
- L'icône de l'application n'est plus posée sur un fond noir, et la fenêtre de démarrage affiche cette icône au lieu d'un dessin approximatif. La double croche est redessinée proprement : plus de trait qui dépasse de la barre.

## [0.0.1] - 2026-11-14

La configuration dans le tableau de bord : le fichier `.env` se règle désormais depuis les paramètres, sans avoir à le chercher sur le disque.

### Ajouts

- Une section « Configuration du bot » dans les paramètres, réservée au propriétaire : jeton et identifiants Discord, adresse fixe et tunnel nommé, accès au réseau local, port, dossiers de musique, plafonds et journaux. Elle signale quand un redémarrage est nécessaire et le propose.
- L'application de bureau existe aussi pour Linux : un AppImage pour toute distribution, et un paquet `.deb` pour Debian, Ubuntu et leurs dérivées.

### Corrections

- npm 12 bloquait les scripts d'installation : ffmpeg et yt-dlp n'étaient plus téléchargés, et le bot ne pouvait rien jouer.
- Deux tests échouaient sous Windows, à cause des fins de ligne CRLF et d'un dossier temporaire impossible à effacer.

### Sécurité

- Les secrets ne sont jamais renvoyés au navigateur, et ce qui peut couper l'accès au tableau de bord ou ouvrir des dossiers du disque ne se change que depuis l'ordinateur du bot.

## 2026-11-13 — Prêt pour la première version

Les derniers réglages avant de publier la version 0.0.1.

### Améliorations

- Node.js 22.12 ou supérieur est désormais exigé, et vérifié au lancement : c'est le minimum réel des dépendances, que la documentation sous-estimait (Node 18).
- La politique de confidentialité et les conditions d'utilisation décrivent le relais de connexion et le partage par Cloudflare.
- L'installeur Windows n'est pas signé : la documentation explique comment passer l'avertissement de SmartScreen.

### Sécurité

- Plus aucun avis de sécurité npm ouvert : undici passe en 6.29.1 et 7.30.2, et la lecture des fichiers locaux utilise un file-type corrigé, qui ne boucle plus sur un fichier ASF malformé.

## 2026-11-12 — Le partage par Cloudflare

Le tableau de bord se partage désormais par un tunnel Cloudflare, sans compte ni installation à faire soi-même.

### Ajouts

- « Joindre depuis l'extérieur » télécharge cloudflared tout seul et ouvre un tunnel Cloudflare en un clic : aucun compte, aucun droit administrateur.
- Qui a un domaine chez Cloudflare peut garder une adresse fixe, en renseignant le jeton de son tunnel (`CLOUDFLARE_TUNNEL_TOKEN`) et son adresse (`PUBLIC_URL`).
- Un relais de retour fixe permet à la connexion Discord de fonctionner avec une adresse de partage qui change à chaque lancement : son adresse se déclare une seule fois dans le portail Discord.
- Les fichiers de plus de 64 Mo s'envoient en morceaux, pour passer le plafond de 100 Mo par requête de Cloudflare sans baisser la taille maximale acceptée ; une coupure ne fait renvoyer que le morceau en cours.

### Améliorations

- Le partage choisi est retenu, et le tunnel se rouvre au lancement suivant.
- Le limiteur de débit reconnaît chaque visiteur derrière le tunnel, au lieu de compter tout le monde comme une seule adresse.

### Suppressions

- Le partage par Tailscale Funnel, et les quatre étapes qu'il demandait.

## 2026-11-11 — L'application de bureau

Le bot s'installe désormais comme une application Windows, sans rien perdre de son tableau de bord dans le navigateur.

### Ajouts

- Un installeur Windows apporte Node.js, le bot et ses dépendances : plus aucun prérequis à installer à la main.
- L'application guide la première configuration, lance le bot, et ouvre le tableau de bord dans sa propre fenêtre une fois le bot prêt ; il reste accessible dans n'importe quel navigateur, ici comme ailleurs.
- Une icône dans la zone de notification garde le bot fenêtre fermée, et permet de le rouvrir, de le redémarrer, de l'éteindre, ou de le lancer avec Windows.
- Une installation existante, avec sa configuration et ses playlists, peut être reprise telle quelle par l'application.

### Améliorations

- Sous l'application, un redémarrage ou un changement de version depuis le tableau de bord est relancé par l'application elle-même, qui garde ainsi la main sur le bot.

## 2026-09-14 — Le dernier avis laissé ouvert

### Sécurité

- Le seul avis de sécurité npm encore ouvert est désormais documenté, raison comprise : `AttachmentExtractor` épingle `file-type` 16.5.4, qui boucle indéfiniment sur un fichier ASF malformé — et une boucle infinie bloque le bot entier.

## 2026-09-13 — L'audit de sécurité

Six failles refermées, de la lecture du jeton dans le journal à l'exploration du disque de l'hôte par un invité.

### Améliorations

- La documentation technique est remise en phase avec le code : chaque affirmation chiffrée revérifiée, cent dix-neuf commits de retard rattrapés.
- Cinq commentaires nommaient des modules et des méthodes qui avaient changé de nom ; ils désignent de nouveau ce qui existe.
- Le dépôt suit le nom qu'il a pris chez GitHub, tirets compris.

### Sécurité

- Le jeton du tableau de bord ne paraît plus dans le journal, et le journal n'est plus servi à tout venant : un invité sans aucun droit pouvait y lire le jeton, puis le présenter.
- Les routes `/api` demandent ce que l'appelant a le droit de faire, et non plus seulement qui il est : un invité sans droit pouvait parcourir le disque de l'hôte et détourner son dossier de téléchargement.
- Une connexion Discord détournée ne vaut plus rien à qui la détourne : l'aller-retour OAuth est lié au navigateur qui l'a commencé.
- Le bot ne va plus frapper aux portes de son propre réseau : une adresse ajoutée à la file ne peut plus désigner une machine interne.
- Reprendre la propriété de l'installation demande de nouveau d'être devant la machine : le jeton circule maintenant dans la barre d'adresse et n'en est plus la preuve.
- Le gestionnaire de lecture n'explore plus le disque de l'hôte pour le compte d'un invité qui n'a que le droit d'ajouter à la file.

## 2026-09-12 — Un en-tête plus sobre

### Ajouts

- Un appui long sur le bouton GitHub ouvre trois gestes de plus : mettre le projet en favori, le partager, signaler un problème.
- L'en-tête d'une playlist dit ce qu'elle contient : nombre de morceaux et durée totale.

### Améliorations

- Le bouton de lecture de « Lecture en cours » a pris le fond, la bordure et le survol de ses trois voisins ; seule sa taille le distingue encore.

### Corrections

- L'infobulle du bouton qui copie une notification n'est plus peinte sous la notification.

## 2026-09-10 — Entre la nuit et le jour

### Ajouts

- Un appui long sur le bouton jour/nuit ouvre un curseur : 0 % la nuit, 100 % le jour, et tout ce qu'il y a entre. Le tableau de bord entier suit.

## 2026-09-09 — Ce que les commandes annoncent

### Ajouts

- La boîte d'activité vocale montre un micro barré quand la détection est fermée, au lieu de laisser croire que personne ne parle.
- Un clic sur le numéro de version, en pied de tiroir, le copie.

### Améliorations

- Le relevé de disposition et le verrou général annoncent leur geste au survol.
- Les trois curseurs de préchargement gagnent un dernier cran, qui ne compte plus : « tout ».

### Corrections

- Accorder un droit à un invité fonctionne : l'interrupteur ne saute plus pour revenir aussitôt.
- Le curseur de préchargement de la file d'attente ne gouverne plus la playlist en cours.

## 2026-09-08 — Aiguillages, tranches et partage

Une playlist peut désormais renvoyer la lecture ailleurs, et les fichiers distants sont demandés par tranches au lieu d'être servis au débit de lecture.

### Ajouts

- Une playlist peut porter un aiguillage : à l'endroit choisi, la lecture bascule vers une autre playlist ou vers la file d'attente.
- Un clic droit sur un aiguillage change sa destination, sans avoir à le supprimer et le reposer.
- La file d'attente a sa propre liste rangée, une par salon vocal.
- L'URL de rappel à déclarer chez Discord se copie depuis la fenêtre de partage.

### Améliorations

- À la souris comme au doigt, ce qui suit le curseur pendant un glisser-déposer est un vrai élément de la page, et non la vignette délavée du système.
- La pochette de repli d'un fichier sans image est servie par le bot, et non plus empruntée à Wikimedia.
- Les deux nombres de sonie ouvrent au clic le réglage qu'ils décrivent.
- Le bouton qui copie une adresse dit laquelle, et occupe sa propre ligne.
- L'invitation nomme le salon où elle part, et son adresse se copie.
- Les trois gestes de la fenêtre de partage ont la taille de l'envoi du lien, deux sections plus bas.
- La confirmation d'envoi se joue en trois temps qui se recouvrent, au lieu de basculer d'un coup.
- Les drapeaux du menu de langue ont les coins arrondis, liseré compris.

### Corrections

- La qualité demandée dans la boîte d'import est celle qui est réellement récupérée, et non le premier flux venu.
- Une vidéo verticale est mesurée sur son petit côté — 1080 × 1920 est du 1080p —, et le bitrate mis en cache est celui qui a été obtenu.
- Une assertion restée en arrière du code, et un fichier qui n'avait rien à faire dans le dépôt.
- Le préchargement prend la piste audio d'origine et un flux, jamais un manifeste HLS que ffmpeg ne sait pas ouvrir.
- Le préchargement demande le fichier par tranches : treize minutes pour un morceau de vingt-cinq, c'était le débit de lecture imposé par la source.
- Les téléchargements vers le disque passent par les mêmes tranches.
- Le navigateur reçoit un flux qu'il sait lire, et non une playlist d'un seul élément.
- La destination d'un aiguillage s'affiche dès qu'elle change, sans attendre un rechargement de la page.
- Un aiguillage atteint avec le mix activé enchaîne sur sa destination, et non sur un flux mort.
- La destination reprend là où le fondu l'a déjà menée, au lieu de repartir de son début.
- Le bot ouvre le tableau de bord à l'adresse où la session vit : la connexion Discord ne se redemande plus à chaque lancement.
- Le vert de la confirmation d'envoi est assez foncé pour que son libellé blanc se lise.
- Un groupe de réglages se referme, et ne fait plus que s'ouvrir.
- Le menu de langue montre des drapeaux dessinés, là où Windows n'affichait que deux lettres.

### Suppressions

- Un script de brouillon resté à la racine du dépôt.

## 2026-09-07 — Le chemin vers l'extérieur

Publier le tableau de bord demandait quatre gestes que rien n'annonçait ; chacun est désormais nommé avant d'être atteint.

### Ajouts

- La fenêtre de partage lit l'état de la machine — Tailscale installé, machine connectée, tunnel monté — au lieu de laisser recopier l'adresse à la main.
- Publier le tableau de bord se fait étape par étape, chacune annoncée avant d'être atteinte.
- L'hôte voit qui frappe à la porte, au lieu de laisser l'invité disparaître sans trace.
- La boîte d'import offre des formats vidéo, et fabrique une image noire quand la source n'en porte pas.
- La résolution se choisit, et l'image fabriquée s'y conforme.

### Améliorations

- Le compte Discord se change depuis les réglages, maintenant que la connexion ne se fait qu'une fois.
- La section du compte dit ce qu'un tableau de bord ouvert à distance ne peut pas accorder.
- Chaque étape du partage nomme ce qu'on vient de faire, au lieu de proposer de « réexaminer ».
- Être admis et recevoir des droits sont deux choses distinctes ; et l'hôte ne figure plus dans la liste des invités.
- Le menu de qualité n'offre plus que les définitions et les débits que la source contient réellement.

### Corrections

- La trace de configuration OAuth — l'URL de rappel à déclarer, l'avertissement quand `PUBLIC_URL` manque — est enfin appelée au démarrage.
- Un même compte tient une session sur plusieurs machines à la fois, sans que l'une ferme l'autre en boucle.

## 2026-09-06 — Ce que le son ne disait pas

### Ajouts

- La sonie du fichier en cours s'affiche à côté du volume : deux morceaux réglés pareil ne s'entendent pas pareil.
- Les deux indicateurs de sonie nomment le morceau qu'ils décrivent, pochette comprise.

### Améliorations

- La file, l'historique et les pistes d'une playlist s'achèvent en fondu plutôt que coupés net, et leur dernière ligne ne se confond plus avec le bord.
- Le lecteur dit pourquoi le son attend, au lieu de tomber en silence.
- Le silence est expliqué tant que le navigateur n'a pas accordé sa confiance à l'adresse du tableau de bord.

### Corrections

- Le journal n'annonce plus un délai de départ que personne n'a changé.
- Une infobulle de sonie laissée ouverte suit le changement de morceau, au lieu de nommer le précédent.

## 2026-09-05 — L'oreille et la porte

### Ajouts

- Le tableau de bord demande de se connecter avec Discord : le jeton prouvait qu'on était devant la machine, jamais qui on était.
- Le bouton de partage joue au survol la remise du contrôle à quelqu'un qui n'est pas encore là.

### Corrections

- Le bot entend de nouveau parler : l'atténuation automatique était morte depuis le passage à discord-player 7, et rien ne le disait.
- Changer de serveur depuis le tableau de bord élit un pilote, et le journal ne prétend plus le contraire.
- Le salon favori est rappelé à l'allumage du bot, et non à chaque redémarrage.

## 2026-09-04 — Aligner les niveaux

### Ajouts

- Chaque morceau reçoit une sonie à viser, et un interrupteur les aligne tous : quinze décibels séparent un master récent d'un enregistrement classique.

### Améliorations

- L'historique du champ d'ajout se lit par pochette et par nom, non par l'adresse qui a été tapée.

### Corrections

- Chacune des trois commandes d'un titre de carte répond à son propre survol, et le verrou est devenu un bouton.
- Le rebond du pavé de vitesse ne se joue que si la valeur a réellement dû bouger.
- La glissade du pavé part d'où la valeur était, non d'où l'ancienne échelle l'avait laissée.
- Une même adresse de flux désigne un seul fichier : une boucle ne peut plus mélanger deux formats et rendre du bruit blanc.

## 2026-09-03 — Le premier lancement, et le disque

Installer le bot demandait un terminal et un éditeur de texte ; le lanceur s'en charge.

### Ajouts

- Le premier lancement passe par Discord, au lieu de renvoyer à un fichier `.env` dont personne n'explique le format.
- Une quatrième destination du champ d'ajout écrit le morceau sur le disque du bot, sans passer par le lecteur.
- La destination « disque » choisit son conteneur : MP3, M4A, FLAC, WAV, OGG, OPUS, WEBM.
- Le champ d'ajout tient son propre historique, aux couleurs du thème, au lieu de laisser faire le navigateur.
- Le dossier de téléchargement du système est à un clic dans le sélecteur de dossier.

### Améliorations

- Le dossier par défaut du bot rejoint les autres raccourcis, en pastille, là où l'on choisit un dossier plutôt qu'en bas où l'on valide.
- Le bouton de validation du sélecteur est centré, et posé sur un pied qui lui donne un sol.
- Le bot retient où le champ d'ajout envoie, serveur par serveur.

### Corrections

- Mettre en pause ne perd plus jusqu'à une seconde du morceau, et la reprise repart d'où l'on s'était arrêté.
- La barre de progression s'arrête où elle était, au lieu de reculer d'une fraction de seconde.
- La règle qui resserre le pied du sélecteur de dossier s'applique enfin.
- Le bouton de validation du sélecteur prend la largeur de son pied, et non une largeur fixe.
- Le trajet de particules suit la destination choisie, et sort de la page quand le fichier part sur le disque.
- La liste des formats n'est plus rognée à une seule ligne, et chaque menu dit à quoi il s'applique.

## 2026-08-29 — Les textes publics, et les gestes qui manquaient

### Ajouts

- Les conditions d'utilisation et la politique de confidentialité que Discord demande pour la vérification, tirées du code plutôt que d'un modèle.
- La boîte d'import dit ce qu'elle accepte : un lien, une recherche, ou un chemin sur la machine du bot.
- Une notification s'écarte d'un glissement de doigt, et porte un bouton pour la fermer.
- Les boutons d'en-tête s'animent au survol, chacun annonçant ce qu'il fait.

### Améliorations

- Les sept fenêtres du tableau de bord se referment toutes des deux mêmes façons : la touche Échap, et le clic à côté.
- Les tiroirs respectent les quatre bords du téléphone, découpe comprise.
- L'icône d'aiguillage est remplie et non tracée : il lui manquait un pour cent d'encre pour avoir la couleur de ses cent quinze voisines.

### Corrections

- Le bouton qui vide la file vide celle qui est à l'écran, et non celle qui attend derrière une playlist.
- Un morceau est hydraté avant d'être diffusé : le tableau de bord ne reçoit plus du silence avec un code 200.
- Le bouton de lecture démarre la source quand le lecteur est vide, au lieu d'annoncer qu'il n'y a rien à jouer.
- La diffusion personnelle survit à un téléphone qui ne regarde pas.

### Suppressions

- La liste de tests manuels de la conversion des identifiants, dressée pour une migration achevée depuis.

## 2026-08-28 — La vidéo au doigt

Vingt changements autour de l'image et du tactile, dont trois murs successifs du plein écran d'iOS.

### Ajouts

- Sur écran tactile, les fenêtres flottantes — la vidéo, le terminal de journal — deviennent des tiroirs : ni l'attrape par l'en-tête ni la poignée de coin n'existent sous un doigt.
- Précédent, lecture et suivant paraissent en grand au centre de l'image.
- Les erreurs du navigateur partent dans le journal du bot : sur un téléphone, une exception reste sinon dans une console que personne n'ouvrira.
- Le tableau de bord s'installe sur l'écran d'accueil du téléphone, seul moyen d'y perdre les barres du navigateur.
- Le tableau de bord dit s'il a été lancé depuis l'écran d'accueil.
- Le plein écran du système, le seul qu'iOS accorde, est offert à la vidéo.

### Améliorations

- Les commandes vidéo s'effacent aussi dans le tiroir, et non seulement en plein écran.
- Un appui sur l'image range les commandes autant qu'il les rappelle.
- L'image est remontée au-dessus de la barre de commandes, qui prend un quart de la hauteur sur un téléphone debout.
- Les commandes qui paraissent en fondu n'ont plus de verre dépoli : un calque dont l'opacité s'anime n'offre rien de stable à échantillonner.
- Les commandes vidéo restent tant qu'une commande est en main.
- La pastille de saut est posée sur l'image, et le disque en son centre.
- Les pastilles de saut s'écartent des boutons de transport, qui prennent plus de la moitié de la largeur sur un téléphone debout.
- Les commandes vidéo ont trois secondes avant de s'effacer, au lieu d'une seconde et demie.
- Le plein écran réellement accordé est demandé à l'appareil, au lieu d'être supposé de mémoire.
- Le plein écran du système est réservé aux vraies vidéos : le visualiseur y revenait en écran noir.

### Corrections

- La diffusion personnelle joue sans connexion vocale : un seul retour anticipé empêchait tout, loin de la maison.
- La pochette est chargée avec l'en-tête de partage qu'il faut, pour que le canevas reste utilisable.
- Le double appui est lu dans les événements tactiles et non dans les clics : reculer de dix secondes marche aussi quand les commandes se sont effacées.

### Suppressions

- Le plein écran du système est retiré : en diffusion personnelle le son ne vient pas de la vidéo, et trois murs successifs le rendaient intenable.

## 2026-08-27 — Le code en anglais

### Ajouts

- Le morceau en cours paraît sur l'écran verrouillé de l'appareil, pochette comprise.

### Améliorations

- Le code est écrit en anglais : 342 identifiants renommés à travers le JS, le CSS, le HTML et les scripts npm, et 570 lignes de journal traduites.

### Corrections

- Le pavé de vitesse envoie la valeur que le doigt a choisie, et le ruban la suit.

## 2026-08-26 — La documentation dans sa langue

### Ajouts

- La documentation embarquée est traduite en anglais, espagnol et allemand, et se lit dans la langue du tableau de bord.

### Corrections

- Le pavé de vitesse et la pochette restent peints sur un téléphone.
- Une connexion refusée est nommée comme telle, avec son remède : le préchargement échouait quinze minutes durant sur un verdict de disque, pour un fichier qui n'avait jamais quitté le réseau.

## 2026-08-25 — Le tableau de bord au téléphone

### Améliorations

- Le tableau de bord et sa documentation sont utilisables sur un téléphone, et la connexion d'un invité ne dépend plus du cache des membres — qui part vide à chaque redémarrage.

## 2026-08-22 — Retouches tactiles

### Corrections

- Ajustements de la fenêtre de documentation sur téléphone.

## 2026-08-19 — Le contrôle partagé

Le tableau de bord n'avait aucune notion de qui agissait : un jeton partagé, dans un cookie, accordait tout à qui le tenait.

### Ajouts

- Couche d'identité et de droits, côté serveur : un droit par geste, relu à chaque message, fermé par défaut sur ce qu'il ne connaît pas.
- La fenêtre de partage et le tableau de bord d'invité, posés sur cette couche.
- La fenêtre de documentation gagne un mode de lecture vertical, à côté de sa double page.
- Un réglage affiche la grille de disposition sous les cartes.

### Améliorations

- Les identifiants français du code passent à l'anglais, en six lots — le protocole WebSocket avec eux.

### Corrections

- L'infobulle du bouton MD/HTML de la documentation suit le changement de langue.

## 2026-08-17 — Premiers correctifs

### Corrections

- Le salon vocal favori est enregistré et retrouvé au démarrage, et l'enchaînement de la file d'attente est corrigé.
- Les trajets de particules sont refondus, et l'ajout comme le retrait d'un serveur Discord fonctionnent depuis le tableau de bord.

## 2026-08-16 — Première version

### Ajouts

- Lecture audio dans un salon vocal Discord, atténuation automatique du volume quand quelqu'un parle, et tableau de bord web pour tout piloter.

[Unreleased]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.6.0...HEAD
[0.6.0]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.0.7...v0.1.0
[0.0.7]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.0.6...v0.0.7
[0.0.6]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.0.5...v0.0.6
[0.0.5]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.0.4...v0.0.5
[0.0.4]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.0.3...v0.0.4
[0.0.3]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.0.2...v0.0.3
[0.0.2]: https://github.com/WolfGang-PRoxa/interactive-music-player/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/WolfGang-PRoxa/interactive-music-player/releases/tag/v0.0.1
