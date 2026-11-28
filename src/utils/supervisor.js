/**
 * supervisor — Le bot tourne-t-il sous la garde de l'application de bureau ?
 *
 * Hors application, le bot se redémarre seul : il lance une nouvelle instance
 * détachée, puis sort (voir `systemHandlers.restartProcess`). Sous
 * l'application (desktop/), une instance détachée échapperait à sa
 * surveillance : l'application la croirait morte, et n'aurait plus de prise
 * sur elle pour l'éteindre avec la fenêtre.
 *
 * L'application pose donc `IMP_SUPERVISOR=desktop` dans l'environnement du bot.
 * Le bot sort alors avec le code 75 ; c'est l'application qui relance, avec
 * `IMP_RESTART=1` comme le faisait le bot lui-même. Le contrat est lu de
 * l'autre côté par `desktop/src/main/supervisor.ts`.
 *
 * Le code 75 est EX_TEMPFAIL de sysexits.h : « réessayez ». Il ne se confond
 * avec aucune sortie du bot — 0 pour une extinction, 1 pour une erreur fatale.
 */

const RESTART_EXIT_CODE = 75;

function isSupervised(env = process.env) {
  return env.IMP_SUPERVISOR === 'desktop';
}

module.exports = {
  RESTART_EXIT_CODE,
  isSupervised,
};
