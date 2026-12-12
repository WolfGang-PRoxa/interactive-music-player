/**
 * Seuils des tests de performance.
 *
 * Ce sont les objectifs du plan d'accélération (12/12/2026), atteints depuis :
 * une mesure au-dessus (OVER) signale un recul. Les valeurs de la 0.3.0 sont
 * notées à côté.
 *
 * `startup` mesure le code source tel quel ; le bot livré, regroupé en un seul
 * fichier, se mesure avec `--bot desktop/.bot --bundled` (seuils
 * `startupBundled`, vérifiés à chaque construction de l'appli).
 *
 * Les temps valent pour la machine de CI (ubuntu, 4 cœurs) ou une machine
 * comparable ; les comptes de modules et les tailles de message valent
 * partout.
 */
module.exports = {
  startup: {
    // 0.3.0 : ~330 ms (Linux, cache chaud)
    reachableMs: 400,
    // 0.3.0 : ~1 450 ms, dont ~650 ms de session YouTube refaite à chaque lancement
    playerReadyMs: 900,
    // 0.3.0 : 600 à 880 ms (chargement synchrone de youtubei.js et analyse du lecteur YouTube)
    maxEventLoopBlockMs: 150,
    // 0.3.0 : ~930 fichiers avant l'ouverture du port (discord.js, extracteurs…).
    // Le code source les garde : c'est le regroupement du bot livré qui les
    // réduit (startupBundled). Ce seuil guette seulement un ajout massif.
    modulesAtListen: 1000,
    // 0.3.0 : ~1 590 fichiers CommonJS, plus ~650 modules ESM de youtubei.js
    modulesAtPlayer: 1000,
    // 0.3.0 : 1 (chargé)
    jsdomLoaded: 0,
  },
  // Le bot livré, regroupé en un seul fichier (desktop/scripts/bundle-bot.js).
  // Mesuré le 12/12/2026 : 15 modules avant le port, 21 en tout.
  startupBundled: {
    modulesAtListen: 50,
    modulesAtPlayer: 100,
  },
  youtube: {
    // 0.3.0 : 650 à 750 ms à chaque lancement (lecteur YouTube retéléchargé et réanalysé)
    sessionWarmMs: 150,
    // 0.3.0 : ~550 ms
    sessionWarmBlockMs: 50,
  },
  state: {
    // Coût d'un état complet pour 3 000 pistes en playlists. 0.3.0 : ~11 ms
    fullStateMs3000: 15,
    // Message de progression d'un téléchargement : 0.3.0 renvoie l'état complet
    // (~1,5 Mo pour 3 000 pistes) jusqu'à 6 à 7 fois par seconde et par onglet.
    progressMessageKb3000: 16,
  },
  audio: {
    // Part d'un cœur pour mixer deux sources et encoder en Opus, par serveur. 0.3.0 : ~1 %
    corePercentPerGuild: 5,
  },
  dashboard: {
    // Chargement de la page jusqu'à l'événement load, onglet neuf. 0.3.0 : ~600 ms (Chromium sans GPU)
    loadMs: 900,
    // Occupation du fil principal du navigateur au repos (animations). 0.3.0 : 10 à 12 % sans GPU
    idleBusyPercent: 15,
  },
};
