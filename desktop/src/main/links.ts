/**
 * Adresses : ce qui peut sortir de l'application vers le navigateur, et ce qui
 * est une adresse web utilisable.
 */

/**
 * Un lien que le navigateur de l'utilisateur saura ouvrir.
 *
 * Ce qui sort d'ici est confié au système : seuls le web et le courriel
 * passent, jamais un fichier ni un protocole d'application.
 */
export function isExternalLink(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol === 'http:' || url.protocol === 'https:') return url.hostname !== '';
  return url.protocol === 'mailto:';
}

/** L'adresse si c'est une adresse web, sans barre finale ; une chaîne vide sinon. */
export function webAddress(value: string): string {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname) return trimmed.replace(/\/+$/, '');
  } catch {
    // pas une adresse
  }
  return '';
}

/** Les dernières lignes non vides d'un texte de journal, sans codes de couleur. */
export function lastLines(text: string, count: number): string | null {
  // eslint-disable-next-line no-control-regex
  const cleaned = text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');
  const kept = cleaned.split(/\r?\n/).filter((line) => line.trim() !== '');
  return kept.length ? kept.slice(-count).join('\n') : null;
}
