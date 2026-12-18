/**
 * Le cycle de vie du bot : préparation, lancement, surveillance, arrêt.
 *
 * L'application **garde** le processus du bot : elle le voit mourir, sait
 * pourquoi, et le relance quand il le demande.
 *
 * ## Le redémarrage
 *
 * Hors application, le bot se redémarre seul : il lance une nouvelle instance
 * détachée, puis sort. Sous l'application, une instance détachée échapperait à
 * la surveillance ; le bot sait donc qu'il est supervisé (`IMP_SUPERVISOR`) et
 * sort avec le code 75. C'est l'application qui relance, avec `IMP_RESTART=1`.
 * Voir src/utils/supervisor.ts.
 *
 * ## Pas de fenêtre de lancement
 *
 * L'application s'ouvre aussitôt sur sa fenêtre principale, celle du tableau
 * de bord. Tant que le serveur du bot n'écoute pas encore, elle affiche une
 * page d'attente embarquée ; dès qu'il répond, elle charge le tableau de bord.
 * La fenêtre d'état ne sert qu'aux moments où il n'y a pas de tableau de bord
 * à montrer : première configuration, panne, extinction.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { botEnvironment, envFile, isBotRoot, logsDir, scriptArgs, type Layout } from './botLayout';
import { inviteUrl, looksLikeToken, PORTAL_URL, validateToken } from './discord';
import { answers, dashboardUrl, endpointOf, send } from './endpoint';
import { hasToken, readEnv, setEnvValues } from './envFile';
import type { Journal } from './journal';
import { lastLines } from './links';
import {
  defaultSetup,
  defaultSnapshot,
  primary,
  secondary,
  danger,
  sequence,
  type Action,
  type Snapshot,
  type StepState,
} from '../shared/view';

/** Code de sortie par lequel le bot demande à être relancé. */
export const RESTART_EXIT_CODE = 75;

export type Phase =
  /** Rien ne tourne. */
  | 'idle'
  /** L'assistant de première configuration est ouvert. */
  | 'setup'
  /** La séquence de lancement est en cours. */
  | 'launching'
  /** Le bot tourne, sous la garde de l'application. */
  | 'running'
  /** Le bot a demandé à être relancé ; la nouvelle instance démarre. */
  | 'restarting'
  /** Une extinction est demandée ; on attend la fin du fondu. */
  | 'stopping'
  /** Un bot tournait déjà, lancé hors de l'application. */
  | 'attached';

/** Un bot répond-il, ou va-t-il répondre ? */
export const botAlive = (phase: Phase): boolean =>
  phase === 'running' || phase === 'restarting' || phase === 'stopping' || phase === 'attached';

/** Ce que le superviseur demande aux fenêtres, à l'icône et au système. */
export interface Host {
  /** Un nouvel état : fenêtre d'état, page d'attente, zone de notification. */
  publish(snapshot: Snapshot, phase: Phase): void;
  showLauncher(): void;
  hideLauncher(): void;
  launcherVisible(): boolean;
  /** Montre la fenêtre principale ; avec une adresse, y charge le tableau de bord s'il n'y est pas déjà. */
  showDashboard(url: string | null): void;
  /** La fenêtre principale existe-t-elle, et montre-t-elle encore la page d'attente ? */
  dashboardWaiting(): boolean;
  dashboardOpen(): boolean;
  closeDashboard(): void;
  openExternal(url: string): void;
  openPath(path: string): void;
  pickFolder(title: string): Promise<string | null>;
  exit(): void;
}

export interface SupervisorOptions {
  host: Host;
  /** Décide quel bot lancer ; lève une erreur lisible s'il n'y en a aucun. */
  resolveLayout(): Layout;
  /** Lancé avec la session : rien ne s'affiche tant que tout va bien. */
  background: boolean;
  /** Les commandes slash sont à réenregistrer : nouvelle version de l'application. */
  deployPending: boolean;
  /** Enregistre le dossier choisi dans l'assistant (`null` : celui de l'application). */
  saveChosenRoot(root: string | null): void;
  /** Avant un premier lancement : reprise des données d'une version précédente. */
  beforeLaunch?(layout: Layout, progress: (caption: string) => void): Promise<void>;
  /**
   * Un déplacement du dossier des fichiers en attente : fait avant le lancement
   * suivant, quand le bot ne tourne pas. `run` ne lève pas : un échec laisse
   * l'ancien dossier en service, et l'application le dit à sa façon.
   */
  filesMove?: { pending(): boolean; run(progress: (caption: string) => void): Promise<void> };
  /** Les écrans de panne proposent « Signaler un problème » (action `report`). */
  reportable?: boolean;
  /** Le journal de l'application : la sortie du bot et les pannes y sont écrites. */
  journal?: Journal;
  env?: NodeJS.ProcessEnv;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Les dernières lignes d'un journal. */
export function tail(file: string, lines: number): string | null {
  try {
    const text = readFileSync(file, 'utf8');
    return lastLines(text.length > 64 * 1024 ? text.slice(-64 * 1024) : text, lines);
  } catch {
    return null;
  }
}

/** Crée `.env` depuis l'exemple s'il manque, pour garder les explications de chaque variable. */
export function ensureEnvFile(layout: Layout): void {
  const env = envFile(layout);
  if (existsSync(env)) return;
  mkdirSync(layout.workDir, { recursive: true });
  const example = join(layout.codeRoot, '.env.example');
  if (existsSync(example)) copyFileSync(example, env);
  else writeFileSync(env, '');
}

export class Supervisor {
  private phase: Phase = 'idle';
  private snapshot: Snapshot = defaultSnapshot();
  private layout: Layout | null = null;
  private child: ChildProcess | null = null;
  /**
   * Incrémenté à chaque processus lancé : la surveillance d'un processus
   * remplacé se tait au lieu de rapporter une mort qui n'en est plus une.
   */
  private generation = 0;
  private lastExit: number | null = null;
  private quitting = false;
  private afterQuit: (() => void) | null = null;
  private background: boolean;
  private deployPending: boolean;
  private clientId = '';
  private prepared = false;
  private readonly host: Host;
  private readonly env: NodeJS.ProcessEnv;
  private readonly journal: Journal | null;

  constructor(private readonly options: SupervisorOptions) {
    this.host = options.host;
    this.background = options.background;
    this.deployPending = options.deployPending;
    this.env = options.env ?? process.env;
    this.journal = options.journal ?? null;
  }

  /** Les dernières lignes du journal de l'application, ou `null` s'il est vide. */
  private journalTail(lines: number): string | null {
    const found = this.journal?.tail(lines) ?? [];
    return found.length ? found.join('\n') : null;
  }

  getSnapshot(): Snapshot {
    return structuredClone(this.snapshot);
  }

  getPhase(): Phase {
    return this.phase;
  }

  getLayout(): Layout | null {
    return this.layout;
  }

  /** Le bot tourne-t-il sous la garde de l'application ? */
  ownsBot(): boolean {
    return this.child !== null;
  }

  // ------------------------------------------------------------------
  //  État
  // ------------------------------------------------------------------

  private update(change: (snapshot: Snapshot) => void = () => {}): void {
    change(this.snapshot);
    this.snapshot.idle = this.phase === 'idle' || this.phase === 'setup';
    this.host.publish(this.getSnapshot(), this.phase);
  }

  private setStep(index: number, state: StepState): void {
    this.update((s) => {
      if (s.steps[index]) s.steps[index].state = state;
      if (state !== 'running') s.progress = null;
    });
  }

  private fail(message: string, details: string | null, actions: Action[]): void {
    this.showFailure(message, details, null, actions);
  }

  /** Comme `fail`, le détail étant la fin d'un journal, affichée en chasse fixe. */
  private failLog(message: string, log: string | null, actions: Action[]): void {
    this.showFailure(message, null, log, actions);
  }

  private showFailure(message: string, details: string | null, log: string | null, actions: Action[]): void {
    this.journal?.error('app', details ? `${message} ${details}` : message);
    if (this.options.reportable && !actions.some((action) => action.id === 'report')) {
      actions = [...actions, secondary('report', 'Signaler un problème')];
    }
    // La page d'attente n'a plus rien à attendre : la panne se dit dans la
    // fenêtre d'état. Un tableau de bord chargé, lui, reste ouvert.
    if (this.host.dashboardWaiting()) this.host.closeDashboard();
    this.phase = this.child ? 'running' : 'idle';
    this.update((s) => {
      s.screen = 'steps';
      s.headline = message;
      s.footer = { message, details, log, tone: 'error', actions };
    });
    this.host.showLauncher();
  }

  // ------------------------------------------------------------------
  //  Fenêtres
  // ------------------------------------------------------------------

  /**
   * Ce qu'un clic sur l'icône, ou une seconde ouverture de l'application,
   * doit montrer : la fenêtre principale tant que le bot tourne ou démarre,
   * la fenêtre d'état sinon.
   */
  showMain(): void {
    if (['running', 'attached', 'launching', 'restarting'].includes(this.phase)) {
      void this.openDashboard();
      return;
    }
    this.host.showLauncher();
  }

  /** Montre la fenêtre principale, et y charge le tableau de bord dès que le serveur répond. */
  async openDashboard(): Promise<void> {
    let url: string | null = null;
    if (this.layout) {
      const endpoint = endpointOf(this.layout);
      if (await answers(endpoint)) url = await dashboardUrl(endpoint);
    }
    this.host.showDashboard(url);
    this.host.hideLauncher();
  }

  async openInBrowser(): Promise<void> {
    if (!this.layout) return;
    this.host.openExternal(await dashboardUrl(endpointOf(this.layout)));
  }

  /** Ouvre le journal de l'application ; à défaut (rien d'écrit encore), son dossier. */
  openLogs(): void {
    const file = this.journal?.file;
    if (file && existsSync(file)) {
      this.host.openPath(file);
      return;
    }
    if (!this.layout) return;
    const dir = logsDir(this.layout);
    mkdirSync(dir, { recursive: true });
    this.host.openPath(dir);
  }

  /** Fermeture de la fenêtre d'état : rien ne s'arrête tant que le bot tourne ou démarre. */
  launcherClosing(): 'hide' | 'quit' {
    return botAlive(this.phase) || this.phase === 'launching' ? 'hide' : 'quit';
  }

  // ------------------------------------------------------------------
  //  Lancement
  // ------------------------------------------------------------------

  /** Lance la séquence de démarrage, sauf si un bot tourne ou démarre déjà. */
  start(): void {
    if (['launching', 'running', 'restarting', 'stopping'].includes(this.phase)) return;
    this.phase = 'launching';
    // La fenêtre principale paraît aussitôt, sur la page d'attente. Sauf au
    // démarrage avec la session, où rien ne s'affiche tant que tout va bien.
    if (!this.background) this.host.showDashboard(null);
    void this.launch();
  }

  private async launch(): Promise<void> {
    this.update((s) => sequence(s, 'Démarrage en cours…', []));

    let layout: Layout;
    try {
      layout = this.options.resolveLayout();
    } catch (err) {
      return this.fail("L'application ne trouve pas le bot.", (err as Error).message, [secondary('quit', 'Quitter')]);
    }
    this.layout = layout;
    this.update((s) => {
      s.root = layout.workDir;
      s.chosenRoot = layout.origin === 'chosen';
    });

    // Un bot répond déjà sur ce port : lancé par le raccourci, ou laissé par
    // une session précédente. On s'y rattache plutôt que d'en lancer un
    // second, qui mourrait sur un port occupé.
    if (await answers(endpointOf(layout))) return this.attach();

    const prepare = !this.prepared && this.options.beforeLaunch !== undefined;
    const move = this.options.filesMove?.pending() ?? false;
    const installDeps = layout.origin !== 'packaged' && !existsSync(join(layout.codeRoot, 'node_modules'));
    const deploy = this.deployPending || installDeps;
    this.deployPending = false;

    const captions: string[] = [];
    if (prepare) captions.push('Reprise des données');
    if (move) captions.push('Déplacement du dossier des fichiers');
    captions.push('Vérification de la configuration');
    if (installDeps) captions.push('Installation des dépendances');
    captions.push('Démarrage du serveur');
    this.update((s) => sequence(s, 'Démarrage en cours…', captions));

    let index = 0;

    if (prepare) {
      this.setStep(index, 'running');
      try {
        await this.options.beforeLaunch!(layout, (caption) => this.update((s) => (s.steps[0].caption = caption)));
      } catch (err) {
        this.setStep(index, 'failed');
        return this.fail('La reprise des données de la version précédente a échoué.', (err as Error).message, [
          primary('start', 'Réessayer'),
          secondary('quit', 'Quitter'),
        ]);
      }
      this.prepared = true;
      this.setStep(index, 'done');
      index += 1;
    }

    if (move) {
      const step = index;
      this.setStep(step, 'running');
      await this.options.filesMove!.run((caption) => this.update((s) => (s.steps[step].caption = caption)));
      this.setStep(step, 'done');
      index += 1;
      // Le bot reçoit le nouveau dossier par son environnement.
      try {
        layout = this.options.resolveLayout();
        this.layout = layout;
      } catch {
        // inchangé : la résolution vient de réussir avec les mêmes réglages
      }
    }

    // Configuration. L'absence de jeton n'est pas une panne : au premier
    // lancement, c'est l'état normal. Elle ouvre donc l'assistant.
    this.setStep(index, 'running');
    try {
      ensureEnvFile(layout);
    } catch (err) {
      this.setStep(index, 'failed');
      return this.fail('Le fichier .env n’a pas pu être créé.', (err as Error).message, [secondary('quit', 'Quitter')]);
    }
    if (!hasToken(readEnv(envFile(layout)))) return this.enterSetup();
    this.setStep(index, 'done');
    index += 1;

    if (installDeps) {
      this.setStep(index, 'running');
      const log = join(logsDir(layout), 'npm-install.log');
      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const ok = await this.runLogged(layout, npm, ['install', '--no-audit', '--no-fund'], log, layout.codeRoot);
      if (!ok) {
        this.setStep(index, 'failed');
        return this.failLog("L'installation des dépendances a échoué.", tail(log, 12), [
          primary('start', 'Réessayer'),
          secondary('open-logs', 'Ouvrir le journal'),
        ]);
      }
      this.setStep(index, 'done');
      index += 1;
    }

    // L'enregistrement des commandes slash passe par l'API REST de Discord,
    // sans rien attendre du bot : il se fait à côté, sans retarder
    // l'ouverture. Son échec n'est pas bloquant ; il sera retenté au prochain
    // lancement.
    if (deploy) {
      const log = join(logsDir(layout), 'npm-deploy.log');
      void this.runLogged(
        layout,
        layout.node.command,
        scriptArgs(layout, 'deploy-commands'),
        log,
        layout.workDir,
        layout.node.env,
      ).then((ok) => {
        if (!ok) this.deployPending = true;
      });
    }

    this.setStep(index, 'running');
    try {
      this.spawnBot(layout, false);
    } catch (err) {
      this.setStep(index, 'failed');
      return this.fail("Le bot n'a pas pu être lancé.", `${layout.node.command} : ${(err as Error).message}`, [
        primary('start', 'Réessayer'),
        secondary('quit', 'Quitter'),
      ]);
    }
    await this.awaitDashboard(layout, index);
  }

  /**
   * Attend que le serveur du tableau de bord réponde, puis l'y charge.
   *
   * Le bot ouvre son serveur avant de se connecter à Discord : il répond
   * d'ordinaire en une ou deux secondes. Le délai de 90 s ne couvre que les
   * machines très lentes ; au-delà, mieux vaut rendre la main.
   */
  private async awaitDashboard(layout: Layout, index: number): Promise<void> {
    const started = Date.now();
    for (;;) {
      if (this.lastExit !== null) {
        const code = this.lastExit;
        this.setStep(index, 'failed');
        if (code === RESTART_EXIT_CODE) return this.relaunch();
        return this.reportExit(code, true);
      }
      if (await answers(endpointOf(layout))) break;
      if (Date.now() - started > 90_000) {
        this.setStep(index, 'failed');
        return this.failLog('Le bot ne répond pas encore.', this.journalTail(12), [
          primary('open-dashboard', 'Ouvrir quand même'),
          secondary('open-logs', 'Ouvrir le journal'),
          secondary('restart', 'Redémarrer'),
        ]);
      }
      await sleep(100);
    }

    this.setStep(index, 'done');
    this.phase = 'running';
    const background = this.background;
    // Le démarrage avec la session ne vaut que pour le premier lancement : un
    // redémarrage demandé ensuite doit se voir.
    this.background = false;
    // Mort entre la réponse du port et le passage en « en marche ».
    if (this.lastExit !== null) return this.exited(this.lastExit);
    this.update((s) => {
      s.headline = 'Le serveur répond.';
      s.footer = null;
    });
    if (!background) await this.openDashboard();
  }

  private spawnBot(layout: Layout, restart: boolean): void {
    // Ce que Node écrit avant que le journal du bot ne soit ouvert — un module
    // introuvable, une erreur de syntaxe — n'irait nulle part sans console :
    // la sortie du processus entre dans le journal de l'application.
    const args = scriptArgs(layout, 'index');
    this.journal?.info('app', `Starting the bot (${layout.origin}): ${layout.node.command} ${args.join(' ')}`);
    const child = spawn(layout.node.command, args, {
      cwd: layout.workDir,
      env: botEnvironment(layout, this.env, { restart }),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout?.on('data', (chunk: Buffer) => this.journal?.output('node', 'stdout', chunk));
    child.stderr?.on('data', (chunk: Buffer) => this.journal?.output('node', 'stderr', chunk));

    this.generation += 1;
    const generation = this.generation;
    this.child = child;
    this.lastExit = null;
    const onEnd = (code: number | null): void => {
      this.journal?.endOutput('node');
      if (this.generation !== generation) return;
      this.journal?.info('app', `The bot exited with code ${code ?? -1}.`);
      this.child = null;
      this.lastExit = code ?? -1;
      this.exited(this.lastExit);
    };
    child.once('exit', onEnd);
    child.once('error', (err) => {
      this.journal?.error('app', 'The bot process failed:', err);
      onEnd(-1);
    });
  }

  private exited(code: number): void {
    if (this.quitting) {
      const then = this.afterQuit ?? (() => this.host.exit());
      this.afterQuit = null;
      then();
      return;
    }
    // Pendant le lancement, c'est la séquence elle-même qui rend compte.
    if (this.phase === 'launching' || this.phase === 'restarting') return;
    const layout = this.layout;
    if (!layout) return;
    // Une extinction demandée finit par « éteint », quel que soit le code.
    if (this.phase === 'stopping') {
      this.host.closeDashboard();
      return this.reportExit(0, false);
    }
    if (code === RESTART_EXIT_CODE) {
      void this.relaunch();
      return;
    }
    this.host.closeDashboard();
    this.reportExit(code, false);
  }

  /** Le bot a demandé à être relancé, ou on le force. */
  private async relaunch(): Promise<void> {
    let layout = this.layout;
    if (!layout) return;
    this.phase = 'restarting';
    this.update((s) => sequence(s, 'Redémarrage en cours…', ['Redémarrage du bot', 'Ouverture du tableau de bord']));
    this.setStep(0, 'running');
    // Le bot est arrêté : c'est le moment d'un déplacement du dossier des fichiers.
    if (this.options.filesMove?.pending()) {
      await this.options.filesMove.run((caption) => this.update((s) => (s.steps[0].caption = caption)));
      try {
        layout = this.options.resolveLayout();
        this.layout = layout;
      } catch {
        // inchangé
      }
      this.update((s) => (s.steps[0].caption = 'Redémarrage du bot'));
    }
    try {
      this.spawnBot(layout, true);
    } catch (err) {
      this.setStep(0, 'failed');
      this.host.closeDashboard();
      return this.fail("Le bot n'a pas pu être relancé.", (err as Error).message, [primary('start', 'Réessayer')]);
    }
    this.setStep(0, 'done');
    this.setStep(1, 'running');

    const started = Date.now();
    for (;;) {
      if (this.lastExit !== null) {
        const code = this.lastExit;
        this.setStep(1, 'failed');
        this.host.closeDashboard();
        if (code === RESTART_EXIT_CODE) return this.relaunch();
        return this.reportExit(code, true);
      }
      if (await answers(endpointOf(layout))) break;
      if (Date.now() - started > 90_000) {
        this.setStep(1, 'failed');
        return this.failLog('Le bot ne répond pas encore.', this.journalTail(12), [
          secondary('open-logs', 'Ouvrir le journal'),
        ]);
      }
      await sleep(100);
    }
    this.setStep(1, 'done');
    this.phase = 'running';
    this.update((s) => (s.headline = 'Le bot a redémarré.'));
    // Une page de tableau de bord ouverte se reconnecte d'elle-même. Il ne
    // reste qu'à charger celle qui attendait, ou à rouvrir la fenêtre quand le
    // redémarrage a été demandé depuis la fenêtre d'état.
    if (this.host.dashboardWaiting() || (this.host.launcherVisible() && !this.host.dashboardOpen())) {
      await this.openDashboard();
    }
  }

  /** Dit pourquoi le bot s'est arrêté, et ce qui le débloque. */
  private reportExit(code: number, atLaunch: boolean): void {
    this.phase = 'idle';
    if (code === 0 && !atLaunch) {
      this.update((s) => {
        sequence(s, 'Le bot est éteint.', []);
        s.footer = {
          message: 'Le bot est éteint.',
          details: "L'état de lecture est sauvegardé et sera restauré au prochain démarrage.",
          log: null,
          tone: 'muted',
          actions: [primary('start', 'Démarrer le bot'), secondary('quit', 'Quitter')],
        };
      });
      this.host.showLauncher();
      return;
    }

    const details = this.journalTail(20);

    // Un jeton refusé est le seul échec de démarrage qui ait une réparation
    // évidente, et le plus probable sur une première installation.
    if (details && (details.includes('TokenInvalid') || details.includes('An invalid token was provided'))) {
      return this.fail(
        'Discord a refusé le jeton du bot.',
        "Le jeton enregistré n'est plus accepté. Il a pu être régénéré depuis sur le portail, ou n'avoir été copié qu'en partie.",
        [primary('reconfigure', 'Reconfigurer'), secondary('open-logs', 'Ouvrir le journal')],
      );
    }

    const message = atLaunch ? "Le bot s'est arrêté aussitôt après son démarrage." : "Le bot s'est arrêté.";
    this.failLog(message, details ?? `Code de sortie ${code}. Aucun détail dans le journal.`, [
      primary('start', 'Relancer'),
      secondary('open-logs', 'Ouvrir le journal'),
      secondary('quit', 'Quitter'),
    ]);
  }

  // ------------------------------------------------------------------
  //  Bot lancé hors de l'application
  // ------------------------------------------------------------------

  private async attach(): Promise<void> {
    const background = this.background;
    this.phase = 'attached';
    this.update((s) => {
      s.screen = 'cards';
      s.headline = 'Le bot est déjà démarré.';
      s.steps = [];
      s.footer = null;
      s.cards = [
        {
          id: 'open-dashboard',
          title: 'Ouvrir le tableau de bord',
          detail: 'Dans cette application',
          glyph: 'dashboard',
          danger: false,
        },
        {
          id: 'open-browser',
          title: 'Ouvrir dans le navigateur',
          detail: "Le tableau de bord reste accessible depuis n'importe quel onglet",
          glyph: 'browser',
          danger: false,
        },
        {
          id: 'restart',
          title: 'Redémarrer le bot',
          detail: 'La lecture reprend où elle en était',
          glyph: 'restart',
          danger: false,
        },
        {
          id: 'shutdown',
          title: 'Éteindre le bot',
          detail: 'Coupe la lecture et arrête le processus',
          glyph: 'shutdown',
          danger: true,
        },
      ];
    });
    if (!background) await this.openDashboard();
  }

  /** Attend que le port se ferme, ou s'ouvre. */
  private async waitPort(layout: Layout, open: boolean, timeoutMs: number): Promise<boolean> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if ((await answers(endpointOf(layout))) === open) return true;
      await sleep(100);
    }
    return false;
  }

  // ------------------------------------------------------------------
  //  Redémarrage, extinction, sortie
  // ------------------------------------------------------------------

  async restart(): Promise<void> {
    const layout = this.layout;
    if (!layout) return this.start();
    if (this.phase === 'running') {
      // Le bot sauvegarde son état et sort avec le code 75 ; la surveillance
      // relance. Sans réponse, on force.
      if (!(await send(endpointOf(layout), 'restartBot'))) {
        this.killChild();
        await this.relaunch();
      }
      return;
    }
    if (this.phase === 'attached') {
      const endpoint = endpointOf(layout);
      if (!(await send(endpoint, 'restartBot'))) {
        return this.fail(
          "La demande de redémarrage n'a pas pu être transmise.",
          `Le tableau de bord n'a pas répondu sur le port ${endpoint.port}.`,
          [secondary('open-logs', 'Ouvrir le journal')],
        );
      }
      this.update((s) => sequence(s, 'Redémarrage en cours…', ["Arrêt de l'instance en cours", 'Redémarrage du bot']));
      this.host.showLauncher();
      this.setStep(0, 'running');
      // Ne pas avoir vu le port tomber n'est pas une erreur : un redémarrage
      // très bref a pu passer entre deux sondages.
      const closed = await this.waitPort(layout, false, 20_000);
      this.setStep(0, closed ? 'done' : 'warned');
      this.setStep(1, 'running');
      if (await this.waitPort(layout, true, 90_000)) {
        this.setStep(1, 'done');
        await this.attach();
      } else {
        this.setStep(1, 'failed');
        this.phase = 'idle';
        this.failLog("Le bot n'est pas revenu.", this.journalTail(12), [
          primary('start', 'Démarrer le bot'),
          secondary('open-logs', 'Ouvrir le journal'),
        ]);
      }
      return;
    }
    this.start();
  }

  /** Demande confirmation avant d'éteindre : couper la lecture ne doit pas tenir à un clic de travers. */
  confirmShutdown(): void {
    this.update((s) => {
      s.footer = {
        message: 'Éteindre le bot ?',
        details:
          'La lecture en cours sera interrompue pour tous les auditeurs. L’état est sauvegardé et sera restauré au prochain démarrage.',
        log: null,
        tone: 'warn',
        actions: [danger('confirm-shutdown', 'Éteindre'), secondary('cancel', 'Annuler')],
      };
    });
    this.host.showLauncher();
  }

  cancel(): void {
    this.update((s) => (s.footer = null));
  }

  async shutdown(): Promise<void> {
    const layout = this.layout;
    if (!layout) return;
    if (this.phase === 'running' || this.phase === 'restarting') {
      this.phase = 'stopping';
      this.update((s) => sequence(s, 'Extinction en cours…', ['Extinction du bot']));
      this.setStep(0, 'running');
      await this.stopOwned(layout);
      return;
    }
    if (this.phase === 'attached') {
      const endpoint = endpointOf(layout);
      if (!(await send(endpoint, 'shutdownBot'))) {
        return this.fail(
          "La demande d'extinction n'a pas pu être transmise.",
          `Le tableau de bord n'a pas répondu sur le port ${endpoint.port}.`,
          [secondary('open-logs', 'Ouvrir le journal')],
        );
      }
      this.host.closeDashboard();
      this.update((s) => sequence(s, 'Extinction en cours…', ['Extinction du bot']));
      this.setStep(0, 'running');
      // L'extinction commence par un fondu, réglable jusqu'à plusieurs
      // secondes : le délai est large.
      if (await this.waitPort(layout, false, 60_000)) {
        this.setStep(0, 'done');
        this.phase = 'idle';
        this.update((s) => {
          s.headline = 'Le bot est éteint.';
          s.footer = {
            message: 'Le bot est éteint.',
            details: "L'état de lecture est sauvegardé et sera restauré au prochain démarrage.",
            log: null,
            tone: 'muted',
            actions: [primary('start', 'Démarrer le bot'), secondary('quit', 'Quitter')],
          };
        });
      } else {
        this.setStep(0, 'failed');
        this.fail("Le bot ne s'est pas arrêté.", null, [secondary('open-logs', 'Ouvrir le journal')]);
      }
    }
  }

  /**
   * Éteint le bot qu'on garde : en douceur par sa WebSocket — fondu et
   * sauvegarde —, de force s'il ne répond pas ou ne sort pas à temps. Dans les
   * deux cas c'est la surveillance qui constate la fin, et `exited` qui en
   * tire la suite.
   */
  private async stopOwned(layout: Layout): Promise<void> {
    const generation = this.generation;
    if (!(await send(endpointOf(layout), 'shutdownBot'))) {
      this.child?.kill();
      return;
    }
    setTimeout(() => {
      if (this.generation === generation) this.child?.kill();
    }, 60_000);
  }

  /** Arrête le processus sans que sa mort soit rapportée : c'est nous qui le remplaçons. */
  private killChild(): void {
    this.generation += 1;
    this.child?.kill();
    this.child = null;
  }

  /**
   * Quitte l'application. Le bot qu'elle garde s'éteint avec elle, en
   * douceur ; un bot lancé ailleurs continue sa vie.
   *
   * `then` remplace la sortie ordinaire : la mise à jour s'en sert pour
   * installer la nouvelle version une fois le bot éteint.
   */
  quit(then?: () => void): void {
    const finish = then ?? (() => this.host.exit());
    if (this.quitting) return;
    this.quitting = true;
    if (!this.child || !this.layout) {
      finish();
      return;
    }
    this.afterQuit = finish;
    this.host.closeDashboard();
    this.phase = 'stopping';
    this.update((s) => sequence(s, 'Extinction en cours…', ['Extinction du bot']));
    this.setStep(0, 'running');
    this.host.showLauncher();
    void this.stopOwned(this.layout);
  }

  /** Tue le bot sans attendre : l'application est fermée par le système. */
  killNow(): void {
    this.killChild();
  }

  // ------------------------------------------------------------------
  //  Assistant de première configuration
  // ------------------------------------------------------------------

  private enterSetup(): void {
    this.host.closeDashboard();
    this.phase = 'setup';
    this.update((s) => {
      s.screen = 'setup';
      s.headline = 'Première configuration';
      s.footer = null;
      s.setup = defaultSetup();
    });
    this.host.showLauncher();
  }

  reconfigure(): void {
    this.enterSetup();
  }

  async submitToken(token: string): Promise<void> {
    const layout = this.layout;
    if (!layout) return;
    if (!looksLikeToken(token)) {
      return this.update((s) => {
        s.setup.status = "Ce texte n'a pas la forme d'un jeton. Sur le portail, onglet Bot : Reset Token, puis Copy.";
        s.setup.tone = 'error';
      });
    }
    this.update((s) => {
      s.setup.busy = true;
      s.setup.status = 'Vérification auprès de Discord…';
      s.setup.tone = 'muted';
    });

    const verdict = await validateToken(token);
    if (verdict.kind === 'accepted') {
      try {
        ensureEnvFile(layout);
        setEnvValues(envFile(layout), [
          ['DISCORD_TOKEN', token.trim()],
          ['DISCORD_CLIENT_ID', verdict.id],
        ]);
      } catch (err) {
        return this.update((s) => {
          s.setup.busy = false;
          s.setup.status = `Le fichier .env n'a pas pu être écrit : ${(err as Error).message}`;
          s.setup.tone = 'error';
        });
      }
      this.clientId = verdict.id;
      this.deployPending = true;
      return this.update((s) => {
        s.headline = "Plus qu'une étape.";
        s.setup.stage = 2;
        s.setup.busy = false;
        s.setup.botName = verdict.name ? `« ${verdict.name} » est reconnu.` : 'Application reconnue.';
      });
    }
    if (verdict.kind === 'rejected') {
      return this.update((s) => {
        s.setup.busy = false;
        s.setup.status =
          'Discord refuse ce jeton. Reprenez-le dans l’onglet Bot, par Reset Token puis Copy — un jeton n’est visible qu’une fois, juste après avoir été régénéré.';
        s.setup.tone = 'error';
      });
    }
    this.update((s) => {
      s.setup.busy = false;
      s.setup.status = `Discord est injoignable pour l'instant (${verdict.reason}). Vérifiez votre connexion, puis collez le jeton de nouveau.`;
      s.setup.tone = 'warn';
    });
  }

  /**
   * Ouvre l'invitation, et démarre le bot sans attendre qu'elle soit
   * acceptée : il démarre très bien sans aucun serveur.
   */
  inviteAndStart(): void {
    if (this.clientId) this.host.openExternal(inviteUrl(this.clientId));
    this.finishSetup();
  }

  finishSetup(): void {
    this.phase = 'idle';
    this.start();
  }

  openPortal(): void {
    this.host.openExternal(PORTAL_URL);
  }

  /** « Utiliser une installation existante » : un clone du dépôt, avec son `.env` et ses `data/`. */
  async chooseFolder(): Promise<void> {
    const picked = await this.host.pickFolder('Dossier du bot (celui qui contient src et package.json)');
    if (!picked) return;
    if (!isBotRoot(picked)) {
      return this.update((s) => {
        s.setup.status = `${picked} ne contient pas le bot : choisissez le dossier où se trouvent src et package.json.`;
        s.setup.tone = 'error';
      });
    }
    try {
      this.options.saveChosenRoot(picked);
    } catch (err) {
      return this.update((s) => {
        s.setup.status = `Le réglage n'a pas pu être enregistré : ${(err as Error).message}`;
        s.setup.tone = 'error';
      });
    }
    this.phase = 'idle';
    this.start();
  }

  /** Revient au bot de l'application. */
  useDefaultFolder(): void {
    try {
      this.options.saveChosenRoot(null);
    } catch {
      // le réglage reste ; le prochain lancement le relira
    }
    this.phase = 'idle';
    this.start();
  }

  /** Lance une commande jusqu'au bout, sa sortie dans un journal. */
  private runLogged(
    layout: Layout,
    command: string,
    args: string[],
    log: string,
    cwd: string,
    extraEnv: Record<string, string> = {},
  ): Promise<boolean> {
    return new Promise((resolve) => {
      mkdirSync(logsDir(layout), { recursive: true });
      const output = createWriteStream(log);
      let child: ChildProcess;
      try {
        child = spawn(command, args, {
          cwd,
          env: { ...this.env, ...extraEnv },
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          // npm.cmd ne se lance pas sans interpréteur de commandes sous Windows.
          shell: process.platform === 'win32' && command.endsWith('.cmd'),
        });
      } catch (err) {
        output.end(`${(err as Error).message}\n`);
        resolve(false);
        return;
      }
      child.stdout?.pipe(output, { end: false });
      child.stderr?.pipe(output, { end: false });
      child.once('error', (err) => {
        output.end(`${err.message}\n`);
        resolve(false);
      });
      child.once('exit', (code) => {
        output.end();
        resolve(code === 0);
      });
    });
  }
}
