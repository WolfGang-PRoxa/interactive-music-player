/**
 * Problems — Ce que l'utilisateur voit quand quelque chose échoue.
 *
 * Le standard « Erreurs et logs » des applications de l'auteur :
 *
 *  - un message dans sa langue, qui dit ce qui s'est passé et quoi faire,
 *    jamais une trace technique : le serveur envoie une clé de traduction et
 *    ses valeurs (`_sendError` dans WebServer.ts), traduites ici ;
 *  - pour un vrai échec, « Copier les détails » (le bouton de copie de la
 *    notification copie alors l'heure, la version, le message et l'erreur
 *    technique) et « Ouvrir le journal » dans la fenêtre de l'application de
 *    bureau, ou « Signaler un problème » ailleurs (navigateur, téléphone) ;
 *  - « Signaler un problème » dans les réglages : la page « New issue » du
 *    dépôt, remplie avec la version, le système et, pour le propriétaire,
 *    les dernières lignes du journal (voir /api/report).
 */
import { byId } from './dom';
import { showToast } from './settingsModal';
import { t as translate } from './state';
import type { ServerNotice } from '../../types/dashboard';

function t(key: string, fallback: string, vars?: Record<string, string | number> | null) {
  const translated = translate(key);
  let text = translated && translated !== key ? translated : fallback;
  for (const [name, value] of Object.entries(vars || {})) text = text.split(`{${name}}`).join(String(value));
  return text;
}

const bridge = () => window.impDesktop || null;
const canOpenLog = () => typeof bridge()?.openLog === 'function';

/** Ouvre la page « New issue » du dépôt, déjà remplie. */
export async function reportProblem() {
  try {
    const response = await fetch('/api/report', { credentials: 'same-origin' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { url } = await response.json();
    // Dans l'application de bureau, un nouvel onglet part dans le
    // navigateur de l'utilisateur (voir desktop/src/main/index.ts).
    window.open(url, '_blank', 'noopener');
  } catch (e) {
    showToast(t('report_failed', 'Impossible de préparer le signalement. Réessayez dans un instant.'));
  }
}

function openLog() {
  if (canOpenLog()) void bridge()!.openLog();
}

/** Le texte de « Copier les détails ». */
function detailsOf(data: ServerNotice, message: string) {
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
 */
export function showServerNotice(data: ServerNotice) {
  if (!data) return;
  const message = data.key ? t(data.key, data.message || '', data.vars) : data.message || '';
  if (!data.failure) {
    showToast(message);
    return;
  }
  const action = canOpenLog()
    ? { label: t('problem_open_log', 'Ouvrir le journal'), onClick: openLog }
    : { label: t('problem_report', 'Signaler un problème'), onClick: () => void reportProblem() };
  showToast(message, action, { details: detailsOf(data, message) });
}

function bind() {
  const report = byId<HTMLButtonElement>('btn-report-problem');
  if (report) report.addEventListener('click', () => void reportProblem());
  const log = byId<HTMLButtonElement>('btn-open-log');
  if (log) {
    log.classList.toggle('hidden', !canOpenLog());
    log.addEventListener('click', openLog);
  }
}

/** Branche le module sur la page ; appelé par boot.ts, dans l'ordre de la page. */
export function start(): void {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
}
