/**
 * Point d'entrée du bot Discord — Musique Interactive avec Audio Ducking.
 *
 * Initialise le client Discord, discord-player, et connecte tous les systèmes :
 * - Chargement dynamique des commandes slash
 * - Gestion du ducking audio via VoiceReceiver
 * - Gestion des événements player (track start, error, etc.)
 */

// --- Version de Node ---
// @discordjs/voice exige Node 22.12, comme le chargement de file-type par
// require(). En deçà, mieux vaut un motif clair qu'une pile d'erreurs.
{
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) {
    console.error(`[Startup] Node.js ${process.versions.node} is too old: the bot needs Node.js 22.12 or above.`);
    process.exit(1);
  }
}

// --- Windows: empêcher les fenêtres de terminal fantômes ---
// Monkey-patch global de child_process.spawn pour forcer windowsHide: true
// Doit être appliqué AVANT tout autre require pour couvrir toutes les librairies.
if (process.platform === 'win32') {
  const cp = require('child_process');
  const originalSpawn = cp.spawn;
  cp.spawn = function patchedSpawn(command, args, options) {
    if (args && !Array.isArray(args)) {
      // spawn(command, options) signature
      options = args;
      args = [];
    }
    options = { windowsHide: true, ...(options || {}) };
    return originalSpawn.call(this, command, args, options);
  };
}

require('dotenv').config();

// AttachmentExtractor attend l'ancienne API de file-type ; le paquet impose la
// version corrigée, qui l'a renommée. Avant le premier require de
// @discord-player/extractor. Voir le module.
require('./utils/fileTypeCompat').installFileTypeCompat();

const { Client, GatewayIntentBits, Collection, Events } = require('discord.js');
const { Player, AudioFilters } = require('discord-player');

// --- Register Custom Speed Filters ---
// Enregistrement dynamique des filtres de tempo de 0.20 à 3.05 par pas de 0.01
for (let s = 0.2; s <= 3.05; s += 0.01) {
  const rounded = Math.round(s * 100) / 100;
  const filterName = `speed_${String(rounded).replace('.', '_')}`;

  let filterString;
  if (rounded < 0.5) {
    filterString = `atempo=0.5,atempo=${Math.round((rounded / 0.5) * 100) / 100}`;
  } else if (rounded > 2.0) {
    filterString = `atempo=2.0,atempo=${Math.round((rounded / 2.0) * 100) / 100}`;
  } else {
    filterString = `atempo=${rounded}`;
  }
  AudioFilters.filters[filterName] = filterString;
}
AudioFilters.filters.muffled = 'lowpass=f=400';
const {
  SpotifyExtractor,
  SoundCloudExtractor,
  AppleMusicExtractor,
  AttachmentExtractor,
} = require('@discord-player/extractor');
const path = require('path');
const fs = require('fs');

const database = require('./database/Database');
const playbackStateManager = require('./database/PlaybackStateManager');
// Doit être chargé avant toute création de queue : installe les accesseurs
// d'état de lecture sur GuildQueue.prototype.
require('./audio/PlaybackSession');
// Même raison : branche le lecteur de discord-player sur le bus de mixage, qui
// porte la diffusion commune et rend possible la superposition de deux pistes.
require('./audio/mix/playerBridge').installBridge();
const DuckingManager = require('./audio/DuckingManager');
const VolumeController = require('./audio/VolumeController');
const preloadManager = require('./audio/PreloadManager');
const presenceManager = require('./audio/PresenceManager');
const embeds = require('./utils/embeds');
const webServer = require('./web/WebServer');
const { versionLabel } = require('./utils/version');
const log = require('./utils/logger');

/*
 * Ce qui échappe à tous les try/catch aboutit ici.
 *
 * Le bot tourne sans console : ce que Node écrit de lui-même sur stderr avant
 * de mourir ne se voit nulle part, et le journal — seule trace qui reste —
 * n'en garde rien. Un jeton refusé au login, par exemple, sortait ainsi sans
 * un mot dans data/logs/, et la fenêtre de lancement ne pouvait qu'annoncer un
 * arrêt sans motif.
 *
 * Les deux gestionnaires ne rattrapent rien : ils écrivent, puis laissent le
 * processus finir. Poursuivre après une erreur dont personne n'a prévu la
 * forme laisserait tourner un bot dans un état inconnu, ce qui est pire que
 * l'arrêt.
 */
function dieLoudly(kind, error) {
  const detail = error instanceof Error ? error.stack || error.message : String(error);
  log.error(`[FATAL] ${kind}: ${detail}`);
  process.exit(1);
}

process.on('uncaughtException', (err) => dieLoudly('Uncaught exception', err));
process.on('unhandledRejection', (reason) => dieLoudly('Unhandled rejection', reason));

// --- Validate env ---
if (!process.env.DISCORD_TOKEN) {
  log.error('[FATAL] DISCORD_TOKEN missing from the .env file');
  log.error('Copy .env.example to .env and fill in your token.');
  process.exit(1);
}

// --- Create Client ---
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages],
});

client.commands = new Collection();
client.duckingManagers = new Map();

// --- Globals ---
let playerInstance = null;
/** Fin de initPlayer() : la reprise de la lecture en a besoin. */
let playerReady = Promise.resolve();

// --- Load Commands ---
function loadCommands() {
  const commandsPath = path.join(__dirname, 'commands');
  const commandFiles = fs.readdirSync(commandsPath).filter((f) => f.endsWith('.js'));

  for (const file of commandFiles) {
    const filePath = path.join(commandsPath, file);
    const command = require(filePath);

    // queue.js exports multiple commands
    if (file === 'queue.js') {
      const { queueCommand, skipCommand, stopCommand, pauseCommand, resumeCommand } = command;
      client.commands.set(queueCommand.data.name, queueCommand);
      client.commands.set(skipCommand.data.name, skipCommand);
      client.commands.set(stopCommand.data.name, stopCommand);
      client.commands.set(pauseCommand.data.name, pauseCommand);
      client.commands.set(resumeCommand.data.name, resumeCommand);
    } else if (command.data && command.execute) {
      client.commands.set(command.data.name, command);
    }
  }

  log.info(`[Commands] ${client.commands.size} commands loaded.`);
}

// --- Initialize discord-player ---
async function initPlayer() {
  const ffmpegPath = require('ffmpeg-static');

  const player = new Player(client, {
    ytdlOptions: {
      quality: 'highestaudio',
      highWaterMark: 1 << 25,
    },
    skipFFmpeg: false,
    ffmpegPath: ffmpegPath,
  });
  playerInstance = player;

  /*
   * youtubei.js et son extracteur pèsent à eux seuls plus de la moitié du
   * temps de chargement du bot (environ 0,5 s sur 0,9 s mesurées, davantage
   * sous Windows où chaque fichier lu passe par l'antivirus). Ils ne servent
   * qu'au lecteur : les charger ici laisse le tableau de bord ouvrir son port
   * avant eux.
   *
   * YouTube peut tenir l'IPv6 de l'hôte pour un robot et continuer de servir
   * son IPv4 : l'extracteur youtubei se replie alors sur celle-ci. Avant
   * l'enregistrement, qui ouvre sa session dès ce moment. Voir le module.
   */
  require('./utils/youtubeNetwork').installYoutubeiFallback();
  // Ni jsdom, inutile ici, ni le lecteur de YouTube retéléchargé et réanalysé
  // à chaque lancement : voir le module.
  const youtubeiStartup = require('./utils/youtubeiStartup');
  youtubeiStartup.deferJsdom();
  youtubeiStartup.installPlayerCache(path.join(require('./utils/dataDirs').cacheDir(), 'youtubei'));
  // Le tableau de bord est déjà affiché : rendre la main entre deux gros
  // chargements le laisse répondre au lieu de geler d'un bloc.
  await new Promise((resolve) => setImmediate(resolve));
  const { YoutubeiExtractor } = require('discord-player-youtubei');
  await player.extractors.register(YoutubeiExtractor, { useYoutubeDL: false });
  await player.extractors.register(SpotifyExtractor, {});
  await player.extractors.register(SoundCloudExtractor, {});
  await player.extractors.register(AppleMusicExtractor, {});

  /*
   * AttachmentExtractor appelle `fileType.fromFile()` sur tout fichier local,
   * avant même de regarder son extension. Le `file-type` qu'il impose
   * (^16.5.4) bouclait indéfiniment sur un ASF malformé (GHSA-5v7r-6r5c-r473) ;
   * les `overrides` imposent la version corrigée, et `utils/fileTypeCompat`
   * lui rend le nom de fonction que l'extracteur connaît.
   *
   * ⚠ Ne jamais lancer `npm audit fix --force` sur ce dépôt : il proposait de
   * rétrograder discord-player en 6.2.1, dont ce projet n'utilise plus l'API.
   */
  await player.extractors.register(AttachmentExtractor, {});

  // Enregistrer les écouteurs d'événements du lecteur
  const { registerPlayerEvents } = require('./audio/PlayerEvents');
  registerPlayerEvents(player, client);

  log.info('[Player] discord-player initialised with the default extractors.');

  // Initialiser le PreloadManager
  preloadManager.init(player);

  // Le gestionnaire de présence prend au passage la main sur le traitement
  // des états vocaux de discord-player (cf. l'en-tête de PresenceManager).
  presenceManager.init(client, player);

  return player;
}

// --- Ducking Setup ---
// --- Ducking Setup ---
function setupDucking(guildId) {
  if (!playerInstance) return;
  const queue = playerInstance.queues.get(guildId);
  log.debug(`[Ducking Debug] setupDucking call - queue found: ${!!queue}`);
  if (!queue) return;

  const settings = database.getSettings(guildId);

  // Démarrer le diffuseur de silence en mode personnel pour maintenir le flux UDP actif
  if (settings.broadcastMode === 'personal' && queue.connection) {
    startSilencePlayer(queue);
  }

  // If manager already exists, update its connection and queue node
  const existingManager = client.duckingManagers.get(guildId);
  log.debug(`[Ducking Debug] existingManager found: ${!!existingManager}`);
  if (existingManager) {
    if (queue.connection) {
      existingManager.updateConnection(queue.connection);
    }
    // Le salon suit le bot. Sans cela, le gestionnaire gardait celui de sa
    // création : la liste des utilisateurs dont la détection vocale est
    // désactivée — tenue par salon — était consultée pour un salon que le
    // bot avait quitté, et l'interrupteur du tableau de bord ne
    // correspondait plus à ce que le ducking appliquait.
    existingManager.setChannelId(queue.channel?.id || null);
    if (existingManager.volumeController) {
      existingManager.volumeController.updateQueueNode(queue.node);
      if (queue.restorePaused || queue.transitioningToEveryone) {
        try {
          queue.node.setVolume(0);
        } catch (err) {}
      }
      log.info(`[Ducking] Queue node and connection updated for guild ${guildId}`);
    }
    return;
  }

  const connection = queue.connection;
  log.debug(`[Ducking Debug] connection found: ${!!connection}`);
  if (!connection) return;

  const volumeController = new VolumeController(queue.node);
  volumeController.setBaseVolume(settings.baseVolume);
  if (queue.restorePaused || queue.transitioningToEveryone) {
    try {
      queue.node.setVolume(0);
    } catch (err) {}
  }

  const channelId = queue.channel?.id || null;
  const duckingManager = new DuckingManager(guildId, channelId, connection, volumeController);

  client.duckingManagers.set(guildId, duckingManager);
  // Store volumeController reference on the duckingManager for commands access
  duckingManager.volumeController = volumeController;

  log.info(`[Ducking] Ducking configured for guild ${guildId} (enabled: ${settings.duckingEnabled})`);
}

function startSilencePlayer(queue) {
  if (queue.silencePlayer) return;

  const { createAudioPlayer, createAudioResource, StreamType } = require('@discordjs/voice');
  const { Readable } = require('stream');

  // Utilisation de objectMode: true pour éviter la concaténation de paquets Opus
  const silenceStream = new Readable({
    objectMode: true,
    read() {},
  });

  const interval = setInterval(() => {
    if (silenceStream.destroyed) {
      clearInterval(interval);
      return;
    }
    try {
      silenceStream.push(Buffer.from([0xf8, 0xff, 0xfe])); // Opus silence frame
    } catch (e) {
      clearInterval(interval);
    }
  }, 20);

  silenceStream.on('close', () => {
    clearInterval(interval);
    silenceStream.destroyed = true;
  });

  const resource = createAudioResource(silenceStream, { inputType: StreamType.Opus });
  const silencePlayer = createAudioPlayer();

  silencePlayer.on('error', (err) => {
    log.error('[SilencePlayer] Error on the silence player:', err.message);
  });

  silencePlayer.play(resource);
  queue.connection.subscribe(silencePlayer);

  queue.silencePlayer = silencePlayer;
  queue.silenceStream = silenceStream;
  log.info(`[SilencePlayer] Silence feed started (objectMode: true) for guild ${queue.guild.id}`);
}

function stopSilencePlayer(queue) {
  if (queue.silencePlayer) {
    try {
      queue.silencePlayer.stop();
    } catch (e) {}
    queue.silencePlayer = null;
  }
  if (queue.silenceStream) {
    try {
      queue.silenceStream.destroy();
    } catch (e) {}
    queue.silenceStream = null;
  }
  log.info(`[SilencePlayer] Silence feed stopped for guild ${queue.guild.id}`);
}

function cleanupDucking(guildId) {
  const manager = client.duckingManagers.get(guildId);
  if (manager) {
    manager.destroy();
    client.duckingManagers.delete(guildId);
    log.info(`[Ducking] Ducking cleaned up for guild ${guildId}`);
  }
  if (playerInstance) {
    const queue = playerInstance.queues.get(guildId);
    if (queue) {
      stopSilencePlayer(queue);
    }
  }
}

client.startSilencePlayer = startSilencePlayer;
client.stopSilencePlayer = stopSilencePlayer;
client.setupDucking = setupDucking;
client.cleanupDucking = cleanupDucking;

// --- Interaction Handler ---
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const command = client.commands.get(interaction.commandName);
  if (!command) return;

  try {
    await command.execute(interaction);
  } catch (error) {
    log.error(`[Command] Error in /${interaction.commandName}:`, error);

    const errorEmbed = embeds.error(
      'Erreur',
      `Une erreur est survenue lors de l'exécution de la commande.\n\`${error.message}\``,
    );

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ embeds: [errorEmbed], ephemeral: true }).catch(() => {});
    } else {
      await interaction.reply({ embeds: [errorEmbed], ephemeral: true }).catch(() => {});
    }
  }
});

// --- Voice State Updates (cleanup personal channels on leave & save state on bot/user move) ---
client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  const guildId = newState.guild?.id || oldState.guild?.id;

  // Si l'état vocal du bot lui-même a changé (connexion, déconnexion, déplacement de salon)
  if (newState.id === client.user.id) {
    log.info(
      `[VoiceStateUpdate] Voice state change detected for bot: ${oldState.channel?.name || 'none'} -> ${newState.channel?.name || 'none'}`,
    );
    if (playerInstance) {
      playbackStateManager.saveState(playerInstance);
    }
  }

  // Quitter le salon en parlant ne produit aucun « fin de parole » : Discord
  // n'annonce que les changements de micro, pas les départs. L'utilisateur
  // restait donc inscrit parmi les locuteurs — halo allumé pour toujours sur
  // le tableau de bord s'il revenait, et volume tenu baissé pour un silence.
  if (guildId && oldState.channelId && oldState.channelId !== newState.channelId) {
    const manager = client.duckingManagers.get(guildId);
    if (manager && manager.channelId === oldState.channelId) {
      manager.forgetSpeaker(oldState.id);
    }
  }

  // Arrivée ou départ d'un humain : le bot rejoint le salon s'il vient de
  // s'habiter, et le quitte s'il vient de se vider. L'écouteur du player ne
  // suffirait pas — il ne se déclenche que si le bot est déjà connecté,
  // c'est-à-dire jamais dans le cas de l'arrivée.
  if (guildId) {
    presenceManager.evaluate(guildId);
  }

  // Si un utilisateur quitte un salon vocal, vérifier s'il faut nettoyer un salon personnel
  if (oldState.channel && !newState.channel) {
    const broadcastManager = require('./broadcast/BroadcastManager');
    if (broadcastManager.hasPersonalChannel(oldState.guild.id, oldState.member.id)) {
      await broadcastManager.cleanupPersonalChannel(oldState.guild, oldState.member.id);
    }
  }

  // Actualiser l'état du dashboard pour rafraîchir la liste des membres vocaux
  if (guildId && webServer) {
    webServer.broadcastState(guildId);
  }
});

// --- Ready ---
client.once(Events.ClientReady, async (readyClient) => {
  // Les extracteurs, enregistrés pendant la connexion, servent à tout ce qui
  // suit : la reprise de la lecture comme les recherches du tableau de bord.
  await playerReady;

  log.success('╔══════════════════════════════════════════════════╗');
  log.success('║   🎵 Interactive Music Bot — Ready!              ║');
  log.success(`║   Connected: ${readyClient.user.tag.padEnd(31)}     ║`);
  log.success(`║   Guilds:    ${String(readyClient.guilds.cache.size).padEnd(31)}     ║`);
  log.success(`║   Version:   ${versionLabel().padEnd(31)}     ║`);
  log.success('╚══════════════════════════════════════════════════╝');

  // Le salon d'ouverture se décide ici, et nulle part ailleurs.
  //
  // Le favori vaut à l'allumage, jamais à la reprise : lancer un bot éteint
  // est un début de session, un redémarrage n'en est pas un. `IMP_RESTART`
  // est posé par l'instance qui se relance (cf. systemHandlers) ; il n'est pas
  // consommé ici, `PlaybackStateManager.restoreAll()` en a besoin ensuite pour
  // supprimer le fondu d'ouverture.
  const resuming = process.env.IMP_RESTART === '1';
  const startup = database.applyStartupChannel({ resuming });
  if (startup) {
    log.info(
      `[Startup] Voice channel ${startup.channelId} (guild ${startup.guildId}), ` +
        `from the ${startup.source === 'last' ? 'last visited channel' : 'favorite channel'}.`,
    );
  }

  // Le tableau de bord, ouvert dès le lancement, devient pleinement
  // utilisable : il reçoit le client Discord et sert ses onglets en attente.
  webServer.start(readyClient, DASHBOARD_PORT, DASHBOARD_HOST);

  // Restaurer l'état de lecture sauvegardé. Le préchargement reste suspendu
  // jusqu'au bout : il purge du cache toute piste absente des files, et
  // celles-ci ne sont complètes qu'une fois la restauration terminée.
  try {
    await playbackStateManager.restoreAll(readyClient, playerInstance);
  } finally {
    preloadManager.setSuspended(false);
  }
  log.info(`[Startup] Playback restored, ${Math.round(process.uptime() * 1000)} ms after the process started.`);

  // Quelqu'un a pu entrer dans un salon pendant la restauration : aucun
  // événement vocal ne le signalera après coup.
  for (const guildId of readyClient.guilds.cache.keys()) {
    presenceManager.evaluate(guildId);
  }

  // Sauvegarde périodique toutes les 5 secondes (pour la progression/timestamp)
  setInterval(() => {
    playbackStateManager.saveState(playerInstance);
  }, 5000);

  // Filet de sécurité de la règle de présence : un événement vocal manqué —
  // redémarrage de la passerelle, connexion établie hors des chemins prévus —
  // laisserait sinon le bot seul dans un salon vide indéfiniment.
  setInterval(() => {
    for (const guildId of readyClient.guilds.cache.keys()) {
      presenceManager.evaluate(guildId);
    }
  }, 30000);
});

// --- Graceful Shutdown ---
process.on('SIGINT', async () => {
  log.info('\n[Shutdown] Shutting down with a fade-out...');

  // Sauvegarder l'état de lecture avec fade-out avant l'arrêt. Pas pendant
  // le démarrage : l'état n'est pas encore restauré, et une file vide
  // écraserait celui de la session précédente.
  if (playerInstance && webServer.ready) {
    try {
      await playbackStateManager.fadeOutAndSaveState(playerInstance, 3000);
    } catch (err) {
      log.error('[Shutdown] Fade-out error:', err.message);
    }
  }

  // Cleanup all ducking managers
  for (const manager of client.duckingManagers.values()) {
    manager.destroy();
  }
  client.duckingManagers.clear();

  // Close database
  database.close();

  // Le carnet des invités et les sessions écrivent en différé : sans cet
  // appel, la dernière venue de quelqu'un se perdrait à chaque extinction.
  try {
    require('./web/guests').flush();
    require('./web/sessions').flush();
  } catch (err) {
    log.error('[Shutdown] Could not save the guest book:', err.message);
  }

  // Destroy client
  client.destroy();

  log.info('[Shutdown] Bot stopped cleanly.');
  process.exit(0);
});

// --- Start ---
const DASHBOARD_PORT = process.env.PORT || 3000;
const DASHBOARD_HOST = process.env.HOST || '127.0.0.1';

(async () => {
  // Le tableau de bord s'ouvre avant tout le reste : l'application de bureau
  // l'affiche aussitôt, et il dit lui-même ce qui attend la fin du démarrage
  // (connexion à Discord, restauration de la lecture). Voir WebServer.listen.
  webServer.listen(DASHBOARD_PORT, DASHBOARD_HOST);
  // Laisse le port s'ouvrir avant les chargements synchrones qui suivent.
  await new Promise((resolve) => setImmediate(resolve));
  loadCommands();

  // La connexion à Discord attend surtout le réseau, la préparation du lecteur
  // surtout le disque et la session YouTube : les mener ensemble fait gagner
  // la durée de la plus courte (environ 1,4 s pour le lecteur). Le lecteur
  // est créé de façon synchrone, avant la moindre réponse de Discord ; ses
  // extracteurs peuvent finir après la connexion, d'où l'attente de
  // `playerReady` dans le gestionnaire ClientReady.
  //
  // Chacune note dans le journal quand elle finit, depuis le lancement du
  // processus : c'est ce qui permet de savoir, sur la machine de
  // l'utilisateur, laquelle des deux retarde le démarrage.
  const sinceStart = () => `${Math.round(process.uptime() * 1000)} ms`;
  const loggingIn = client.login(process.env.DISCORD_TOKEN).then((result) => {
    log.info(`[Startup] Signed in to Discord, ${sinceStart()} after the process started.`);
    return result;
  });
  playerReady = initPlayer().then((player) => {
    log.info(`[Startup] Player ready, ${sinceStart()} after the process started.`);
    return player;
  });
  await Promise.all([loggingIn, playerReady]);
})();
