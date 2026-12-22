/**
 * configHandlers — La section « Configuration » des paramètres.
 *
 * Deux messages, réservés au propriétaire (voir permissions.ts) : lire ce que
 * le `.env` contient, et y écrire. Les règles — ce qui peut se lire, ce qui ne
 * se change que devant la machine — sont dans botConfig.js ; ici, on ne fait
 * que transmettre, avec ce que seule la connexion sait : d'où elle vient.
 */

import * as botConfig from '../../botConfig';
import log from '../../../utils/logger';
import type { BotConfigState } from '../../../types/dashboard';
import type { DashboardSocket, HandlerContext } from '../../../types/web';
import { serverMessage } from '../../serverMessage';

function send(ws: DashboardSocket, data: BotConfigState) {
  try {
    ws.send(serverMessage({ type: 'configState', data }));
  } catch (e) {
    // Socket fermée entre-temps : rien à sauver.
  }
}

function context(ws: DashboardSocket) {
  return { fromThisMachine: Boolean(ws.fromThisMachine) };
}

function handleConfigState(ctx: HandlerContext) {
  send(ctx.ws, botConfig.snapshot(context(ctx.ws)));
}

function handleConfigUpdate(ctx: HandlerContext) {
  const { ws, data } = ctx;
  const result = botConfig.apply(data && data.values, context(ws));
  if (result.detail) log.error('[Config] Could not write the .env file:', result.detail);
  if (result.saved.length) {
    // Les noms seulement : une valeur peut être un secret.
    log.info(`[Config] .env updated from the dashboard: ${result.saved.join(', ')}.`);
  }
  send(ws, {
    ...botConfig.snapshot(context(ws)),
    result: { ok: result.ok, errors: result.errors, saved: result.saved },
  });
}

export { handleConfigState, handleConfigUpdate };
