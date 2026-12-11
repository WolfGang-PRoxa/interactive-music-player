/**
 * Problems — Ce que l'utilisateur voit quand quelque chose échoue.
 *
 * Le standard « Erreurs et logs » des applications de l'auteur :
 *
 *  - un message dans sa langue, qui dit ce qui s'est passé et quoi faire,
 *    jamais une trace technique : le serveur envoie une clé de traduction et
 *    ses valeurs (`_sendError` dans WebServer.js), traduites ici ;
 *  - pour un vrai échec, « Copier les détails » (le bouton de copie de la
 *    notification copie alors l'heure, la version, le message et l'erreur
 *    technique) et « Ouvrir le journal » dans la fenêtre de l'application de
 *    bureau, ou « Signaler un problème » ailleurs (navigateur, téléphone) ;
 *  - « Signaler un problème » dans les réglages : la page « New issue » du
 *    dépôt, remplie avec la version, le système et, pour le propriétaire,
 *    les dernières lignes du journal (voir /api/report).
 */

window.MusicPlayer = window.MusicPlayer || {};

(function () {
  'use strict';

  function t(key, fallback, vars) {
    const translated = typeof window.MusicPlayer.t === 'function' ? window.MusicPlayer.t(key) : key;
    let text = translated && translated !== key ? translated : fallback;
    for (const [name, value] of Object.entries(vars || {})) text = text.split(`{${name}}`).join(String(value));
    return text;
  }

  const bridge = () => window.impDesktop || null;
  const canOpenLog = () => Boolean(bridge() && typeof bridge().openLog === 'function');

  /** Ouvre la page « New issue » du dépôt, déjà remplie. */
  async function reportProblem() {
    try {
      const response = await fetch('/api/report', { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { url } = await response.json();
      // Dans l'application de bureau, un nouvel onglet part dans le
      // navigateur de l'utilisateur (voir desktop/src/main/index.ts).
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      window.MusicPlayer.showToast(
        t('report_failed', 'Impossible de préparer le signalement. Réessayez dans un instant.'),
      );
    }
  }

  function openLog() {
    if (canOpenLog()) void bridge().openLog();
  }

  /** Le texte de « Copier les détails ». */
  function detailsOf(data, message) {
    let when = data.at || '';
    try {
      if (data.at) when = new Date(data.at).toLocaleString();
    } catch (e) {}
    const lines = [`Interactive Music Player ${data.version ? `v${data.version}` : ''}`.trim(), when, message];
    if (data.details) lines.push('', data.details);
    return lines.filter((line, i) => line || i > 2).join('\n');
  }

  /**
   * Une notification du serveur (`type: 'error'`).
   * @param {{ message: string, key?: string, vars?: object, failure?: boolean, details?: string, at?: string, version?: string }} data
   */
  window.MusicPlayer.showServerNotice = function (data) {
    if (!data) return;
    const message = data.key ? t(data.key, data.message || '', data.vars) : data.message || '';
    if (!data.failure) {
      window.MusicPlayer.showToast(message);
      return;
    }
    const action = canOpenLog()
      ? { label: t('problem_open_log', 'Ouvrir le journal'), onClick: openLog }
      : { label: t('problem_report', 'Signaler un problème'), onClick: () => void reportProblem() };
    window.MusicPlayer.showToast(message, action, { details: detailsOf(data, message) });
  };

  window.MusicPlayer.reportProblem = reportProblem;

  function bind() {
    const report = document.getElementById('btn-report-problem');
    if (report) report.addEventListener('click', () => void reportProblem());
    const log = document.getElementById('btn-open-log');
    if (log) {
      log.classList.toggle('hidden', !canOpenLog());
      log.addEventListener('click', openLog);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
