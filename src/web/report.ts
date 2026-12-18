/**
 * report — « Signaler un problème » : la page « New issue » du dépôt, déjà
 * remplie.
 *
 * Aucun compte n'est demandé dans l'application : la personne relit l'issue
 * sur GitHub et l'envoie elle-même. Le corps porte la version, le système et,
 * pour le propriétaire seulement, les dernières lignes du journal — déjà sans
 * secrets (voir utils/logCore.ts).
 */

import os from 'os';

const REPO = 'WolfGang-PRoxa/interactive-music-player';

/** GitHub refuse les adresses trop longues : le corps est raccourci au-delà. */
const MAX_BODY = 6000;

/** Le système, en une ligne : « Windows_NT 10.0.26100 x64 ». */
function systemLabel(): string {
  return `${os.type()} ${os.release()} ${process.arch}`;
}

/** Ce que le corps de l'issue reprend. */
interface ReportInput {
  description?: string;
  version?: string;
  system?: string;
  logLines?: string[];
}

function reportBody({ description = '', version = '?', system = '?', logLines = [] }: ReportInput): string {
  const parts = [
    '## Description',
    String(description).trim() || '_What happened, and what you expected instead._',
    '',
    '## Environment',
    `- Interactive Music Player: ${version}`,
    `- System: ${system}`,
  ];
  if (logLines.length) {
    parts.push('', `## Log (last ${logLines.length} lines)`, '', '```text', ...logLines, '```');
  }
  return parts.join('\n');
}

/** Raccourcit le corps en gardant la fin du journal : les lignes les plus récentes. */
function fitBody(input: ReportInput, max = MAX_BODY): string {
  const lines = [...(input.logLines || [])];
  let body = reportBody({ ...input, logLines: lines });
  while (body.length > max && lines.length) {
    lines.shift();
    body = reportBody({ ...input, logLines: lines });
  }
  return body.length > max ? `${body.slice(0, max - 1)}…` : body;
}

/** L'adresse de la page « New issue », remplie. */
function issueUrl({ title = '', ...input }: ReportInput & { title?: string }): string {
  const query = new URLSearchParams({
    title: String(title).trim() || 'Problem in Interactive Music Player',
    body: fitBody(input),
  });
  return `https://github.com/${REPO}/issues/new?${query}`;
}

export { REPO, MAX_BODY, systemLabel, reportBody, fitBody, issueUrl };
