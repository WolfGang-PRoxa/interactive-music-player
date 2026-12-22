/**
 * État, journalisation client et cycle de vie du process.
 *
 * Chaque handler reçoit le contexte assemblé par wsHandler :
 * { ws, data, webServer, player, queue, currentGuildId, dispatch }.
 */
import database from '../../../database/Database';
import playbackStateManager from '../../../database/PlaybackStateManager';
import log from '../../../utils/logger';
import * as supervisor from '../../../utils/supervisor';
import type { HandlerContext, WebServer } from '../../../types/web';
import { serverMessage } from '../../serverMessage';

function handleRequestState(ctx: HandlerContext) {
  const { webServer, currentGuildId } = ctx;

  webServer.broadcastState(currentGuildId);
}

/**
 * Le client a joué le fade-in de démarrage laissé en attente.
 *
 * En diffusion personnelle, le son sort du navigateur : le fade-in ne peut pas
 * être appliqué au démarrage du bot, faute d'auditeur. Il reste donc en attente
 * sur la file jusqu'à l'ouverture du tableau de bord, qui le joue puis le
 * consomme ici — une seule fois, même si plusieurs onglets sont ouverts.
 */
function handleStartupFadeinConsumed(ctx: HandlerContext) {
  const { queue, webServer, currentGuildId } = ctx;

  if (queue && queue.pendingStartupFadein) {
    queue.pendingStartupFadein = null;
    log.info('[WebServer] Startup fade-in played by the dashboard.');
    webServer.broadcastState(currentGuildId);
  }
}

/**
 * Le tiroir du tableau de bord s'ouvre ou se ferme : (dés)abonnement au flux
 * mémoire haute cadence, qui n'a de sens que tant qu'il est affiché.
 * Voir WebServer.setFluxMemoire.
 */
function handleMemoryStream(ctx: HandlerContext) {
  const { ws, data, webServer } = ctx;

  webServer.setMemoryStream(ws, !!(data && data.enabled));
}

function handleClientLog(ctx: HandlerContext) {
  const { data } = ctx;

  if (data && data.message) {
    const tag = data.source ? `[${data.source}]` : '[Client Log]';
    log.info(`${tag} ${data.message}`);
  }
}

/**
 * Sauvegarde l'état de lecture, arrête le serveur et relance le process.
 *
 * Les arguments et surtout le répertoire de travail sont conservés : la racine
 * partagée porte `.env` et `data/`, que la nouvelle instance doit retrouver.
 *
 * @param webServer
 */
function restartProcess(webServer: WebServer) {
  const entryPoint = process.argv[1];

  // Pendant le démarrage, l'état de lecture n'est pas encore restauré : le
  // sauvegarder écraserait celui de la session précédente par une file vide.
  if (webServer.ready === false) {
    log.info('[WebServer] Restart during startup: the saved playback state is kept as it is.');
  } else {
    try {
      const { useMainPlayer } = require('discord-player') as typeof import('discord-player');
      const player = useMainPlayer();
      playbackStateManager.saveState(player);
      log.info('[WebServer] Playback state saved instantly before the restart.');
    } catch (saveErr) {
      log.error('[WebServer] Error saving the state before the restart:', (saveErr as Error).message);
    }
  }

  try {
    webServer.wss.close();
    webServer.server.close();

    // Sous l'application de bureau, c'est elle qui relance : une
    // instance détachée échapperait à sa surveillance. Voir
    // src/utils/supervisor.ts.
    if (supervisor.isSupervised()) {
      log.info('[WebServer] Server stopped. The desktop app restarts the bot.');
      process.exit(supervisor.RESTART_EXIT_CODE);
      return;
    }

    log.info(`[WebServer] Server stopped. Starting the new instance: ${entryPoint}`);

    const spawn = (require('child_process') as typeof import('child_process')).spawn;
    // Les options de Node aussi : un clone exécute le source TypeScript à
    // travers tsx (`--import tsx`).
    const args = [...process.execArgv, entryPoint, ...process.argv.slice(2)];
    const executor = process.argv[0];

    const child = spawn(executor, args, {
      // Le redémarrage se veut transparent : l'état est sauvegardé sans
      // fade-out, la musique n'est pas coupée. La nouvelle instance doit
      // donc s'abstenir du fade-in de démarrage, qui en est la
      // contrepartie et trahirait la coupure.
      env: { ...process.env, IMP_RESTART: '1' },
      cwd: process.cwd(),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();

    process.exit(0);
  } catch (err) {
    log.error('[WebServer] Error during the restart:', (err as Error).message);
    process.exit(1);
  }
}

function handleRestartBot(ctx: HandlerContext) {
  const { webServer } = ctx;

  log.info('[WebServer] Restart request received. Instant state save (the music keeps going, no fade-out)...');

  const payload = serverMessage({ type: 'status', data: { status: 'restarting' } });
  webServer.wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.send(payload);
    }
  });

  restartProcess(webServer);
}

async function handleShutdownBot(ctx: HandlerContext) {
  const { ws, webServer } = ctx;

  // Rien ne joue encore, et l'état de lecture n'est pas restauré : pas de
  // fondu, et surtout pas de sauvegarde, qui écraserait celui de la session
  // précédente par une file vide.
  if (webServer.ready === false) {
    log.info('[WebServer] Shutdown requested during startup: stopping right away.');
    try {
      webServer.wss.close();
      webServer.server.close();
    } catch (e) {}
    process.exit(0);
    return;
  }

  const guildId = ws.guildId || webServer.client?.guilds?.cache?.first()?.id;
  const settings = database.getSettings(guildId as string);
  const fadeoutEnabled = settings.fadeoutEnabled !== undefined ? !!settings.fadeoutEnabled : true;
  const fadeoutDurationSecs = settings.fadeoutDuration !== undefined ? parseFloat(String(settings.fadeoutDuration)) : 5;
  const fadeDurationMs = fadeoutEnabled ? Math.round(fadeoutDurationSecs * 1000) : 0;

  log.info(`[WebServer] Shutdown request received. Starting the ${fadeDurationMs / 1000}s fade-out...`);

  const payload = serverMessage({
    type: 'status',
    data: {
      status: 'shutting_down',
      fadeoutEnabled,
      fadeoutDuration: fadeoutDurationSecs,
    },
  });
  webServer.wss.clients.forEach((cClient) => {
    if (cClient.readyState === 1) {
      cClient.send(payload);
    }
  });

  try {
    const { useMainPlayer } = require('discord-player') as typeof import('discord-player');
    const player = useMainPlayer();
    await playbackStateManager.fadeOutAndSaveState(player, fadeDurationMs);
  } catch (saveErr) {
    log.error('[WebServer] Fade-out error before shutdown:', (saveErr as Error).message);
  }

  try {
    if (webServer.wss) {
      webServer.wss.clients.forEach((c) => {
        try {
          c.close();
        } catch (e) {}
      });
      try {
        webServer.wss.close();
      } catch (e) {}
    }
    if (webServer.server) {
      try {
        webServer.server.close();
      } catch (e) {}
    }
    if (webServer.client) {
      const cl = webServer.client;
      if (cl.duckingManagers) {
        for (const manager of cl.duckingManagers.values()) {
          try {
            manager.destroy();
          } catch (e) {}
        }
        cl.duckingManagers.clear();
      }
      try {
        cl.destroy();
      } catch (e) {}
    }

    log.info('[WebServer] Server stopped after the fade-out. Bot fully shut down.');
    setTimeout(() => process.exit(0), 100);
    process.exit(0);
  } catch (err) {
    log.error('[WebServer] Error during the shutdown:', (err as Error).message);
    process.exit(1);
  }
}

export {
  handleRequestState,
  handleStartupFadeinConsumed,
  handleMemoryStream,
  handleClientLog,
  handleRestartBot,
  handleShutdownBot,
  restartProcess,
};
