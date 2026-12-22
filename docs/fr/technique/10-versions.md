# 10 — Versions

[← Sommaire](README.md)

Une installation porte une seule version du bot : celle que l'application de
bureau a livrée. Il n'y a plus de catalogue de releases ni de bascule entre
versions depuis le tableau de bord ; l'application se met à jour d'un bloc,
fenêtre, bot et dépendances ensemble, depuis les releases GitHub.

---

## Une application, une version

Le code du bot et ses `node_modules` sont livrés dans le dossier du programme,
sous `resources/bot/`, et remplacés à chaque mise à jour. Rien n'est recopié
ailleurs : les données vivent à part et ne sont jamais touchées.

[`src/utils/version.ts`](../../../src/utils/version.ts) lit la version dans le
`package.json` livré avec le code. L'application pose `IMP_PACKAGED=1` dans
l'environnement du bot : il s'affiche alors par son numéro, `v0.1.0` par
exemple. Sans elle, c'est du code en cours d'écriture, affiché `DEV (0.1.0)`.

## Les mises à jour

L'application ([`desktop/`](../../../desktop/)) s'appuie sur electron-updater,
comme les autres applications de bureau du même auteur. Ses réglages
s'affichent dans les Paramètres Généraux, sous la version, seulement dans la
fenêtre de l'application ; depuis un navigateur, on ne voit que la version.

| Réglage | Par défaut |
|---|---|
| Vérifier au démarrage, puis à intervalle régulier | Activé, toutes les heures |
| Télécharger automatiquement, en arrière-plan | Activé |
| Installer à la fermeture de l'application | Activé |
| Afficher les nouveautés après une mise à jour | Activé |
| « Rechercher maintenant » et « Redémarrer pour installer » | Toujours proposés |

Avant d'installer, le bot s'éteint en douceur : fondu, puis sauvegarde de
l'état de lecture, repris au lancement suivant.

## Où vivent les données

| Quoi | Où |
|---|---|
| `.env`, réglages, playlists, sessions, journaux | `%APPDATA%\Interactive Music Player\` |
| Imports, cache de préchargement, téléchargements | `%LOCALAPPDATA%\Interactive Music Player\` |
| Réglages de l'application | `%APPDATA%\Interactive Music Player\desktop.json` |
| Programme | `%LOCALAPPDATA%\Programs\interactive-music-player\` |

Le bot est lancé avec le premier dossier comme répertoire de travail : tout ce
qui se résout depuis `process.cwd()` y trouve `.env` et `data/`. Le second lui
est désigné par `IMP_HEAVY_DIR`, lu par
[`src/utils/dataDirs.ts`](../../../src/utils/dataDirs.ts). Au premier lancement,
la 0.1.0 reprend les données de la 0.0.7, rangées sous
`%LOCALAPPDATA%\com.wolfgangproxa.interactive-music-player\bot\`.

## En développement

Lancé depuis le code (`npm start`, ou `npm run dev` dans `desktop/`), le bot
garde `.env` et `data/` à la racine du dépôt, et le tableau de bord affiche
« DEV ». C'est la seule version de développement : ce qui se distribue est
toujours l'application installée, qui ne lance que le bot livré avec elle.

## En cas de modification

- Résoudre un chemin de données depuis `process.cwd()` ou `dataDirs`, jamais
  depuis `__dirname` : ce serait le dossier du programme, remplacé à chaque mise
  à jour.
- Une donnée lourde (média, cache) passe par `dataDirs.heavyDir()`, pour finir
  dans `%LOCALAPPDATA%` et non dans le profil itinérant.
