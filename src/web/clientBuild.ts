/**
 * Construit le tableau de bord quand le bot tourne depuis son source.
 *
 * L'application livrée porte `public/build/` déjà construit et n'a plus de
 * dossier `client/` : rien de tout cela n'y sert. Dans le dépôt, la page est
 * construite à sa première demande, puis à chaque modification du source ; il
 * suffit de la recharger. Attendre la première demande évite de lancer esbuild
 * pour un bot dont personne n'ouvre le tableau de bord.
 */
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import log from '../utils/logger';

const CLIENT = path.join(__dirname, 'client', 'main.ts');

let ready: Promise<void> | null = null;

async function startBuild(): Promise<void> {
  // Désignés par des variables : rien de ceci ne doit entrer dans le bot regroupé.
  const [builder, tool] = [path.join(__dirname, '..', '..', 'tools', 'build-client.js'), 'esbuild'];
  const { clientOptions } = require(builder);
  const context = await require(tool).context(clientOptions(__dirname));
  await context.rebuild();
  await context.watch();
}

/** Retient les demandes de `/build` jusqu'à la fin de la première construction. */
export function clientBuild() {
  const fromSource = fs.existsSync(CLIENT);
  return (_req: Request, _res: Response, next: NextFunction): void => {
    if (!fromSource) return next();
    ready ??= startBuild().catch((err) => {
      log.error('[WebServer] Dashboard build failed:', err);
      ready = null;
    });
    void ready.then(() => next());
  };
}
