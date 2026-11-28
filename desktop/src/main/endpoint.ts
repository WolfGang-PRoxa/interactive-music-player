/**
 * Le serveur du tableau de bord, vu de l'application : son port, son jeton,
 * son adresse, et de quoi lui envoyer un message.
 */

import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';

import { envFile, type Layout } from './botLayout';
import { readEnv } from './envFile';
import { webAddress } from './links';

export interface Endpoint {
  port: number;
  token: string;
  env: Map<string, string>;
}

export function endpointOf(layout: Layout): Endpoint {
  const env = readEnv(envFile(layout));
  const port = Number.parseInt((env.get('PORT') ?? '').trim(), 10);
  let token = (env.get('DASHBOARD_TOKEN') ?? '').trim();
  if (!token) {
    try {
      token = readFileSync(join(layout.workDir, 'data', 'dashboard-token'), 'utf8').trim();
    } catch {
      token = '';
    }
  }
  return { port: Number.isInteger(port) && port > 0 ? port : 3000, token, env };
}

/** Le port répond-il sur cette machine ? */
export function portAnswers(port: number, timeoutMs = 150): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    const done = (ok: boolean): void => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

export const answers = (endpoint: Endpoint): Promise<boolean> => portAnswers(endpoint.port);

/**
 * L'adresse à ouvrir.
 *
 * Celle par laquelle le bot dit être joint (`/api/clients`), sinon
 * `PUBLIC_URL`, sinon `HOST:PORT` — `localhost` pour une écoute sur toutes les
 * interfaces. Le jeton suit en paramètre, comme dans le lien de la console.
 */
export async function dashboardUrl(endpoint: Endpoint): Promise<string> {
  let base = '';
  try {
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/api/clients`, {
      headers: endpoint.token ? { Authorization: `Bearer ${endpoint.token}` } : {},
      signal: AbortSignal.timeout(2000),
    });
    if (response.ok) {
      const body = (await response.json()) as { entry?: unknown };
      if (typeof body.entry === 'string') base = webAddress(body.entry);
    }
  } catch {
    // le serveur n'a pas répondu : on se rabat sur la configuration
  }
  if (!base) base = webAddress(endpoint.env.get('PUBLIC_URL') ?? '');
  if (!base) {
    let host = (endpoint.env.get('HOST') ?? '').trim() || 'localhost';
    if (['0.0.0.0', '::', '127.0.0.1'].includes(host)) host = 'localhost';
    base = `http://${host}:${endpoint.port}`;
  }
  return endpoint.token ? `${base}/?token=${encodeURIComponent(endpoint.token)}` : `${base}/`;
}

/**
 * Envoie un message au bot par sa WebSocket : `restartBot`, `shutdownBot`. Le
 * même chemin que le bouton du tableau de bord, donc la même extinction en
 * douceur — fondu, sauvegarde de l'état de lecture.
 */
export function send(endpoint: Endpoint, type: string): Promise<boolean> {
  return new Promise((resolve) => {
    const query = endpoint.token ? `?token=${encodeURIComponent(endpoint.token)}` : '';
    let socket: WebSocket;
    try {
      socket = new WebSocket(`ws://127.0.0.1:${endpoint.port}/${query}`);
    } catch {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      socket.close();
      resolve(false);
    }, 4000);
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ type }));
      // Le temps que le message parte avant de fermer.
      setTimeout(() => {
        clearTimeout(timer);
        socket.close();
        resolve(true);
      }, 250);
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}
