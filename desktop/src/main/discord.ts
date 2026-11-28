/**
 * Ce que l'assistant de première configuration demande à Discord.
 *
 * Le jeton est vérifié avant d'être écrit dans `.env` : un jeton refusé ne doit
 * pas faire démarrer un bot qui mourrait aussitôt sur « TokenInvalid ».
 */

const USER_AGENT = 'DiscordBot (https://github.com/WolfGang-PRoxa/interactive-music-player, 1.0)';

export const PORTAL_URL = 'https://discord.com/developers/applications';

/**
 * Permissions de l'invitation : voir les salons (1 << 10), se connecter
 * (1 << 20), parler (1 << 21), gérer les salons (1 << 4), déplacer des membres
 * (1 << 24).
 */
const INVITE_PERMISSIONS = (1 << 10) + (1 << 20) + (1 << 21) + (1 << 4) + (1 << 24);

export function inviteUrl(clientId: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=${INVITE_PERMISSIONS}&scope=bot+applications.commands`;
}

/** La forme d'un jeton de bot : trois parties en base64url, de longueurs minimales. */
export function looksLikeToken(text: string): boolean {
  const parts = text.trim().split('.');
  const minimums = [16, 5, 20];
  return parts.length === 3 && parts.every((part, i) => part.length >= minimums[i] && /^[A-Za-z0-9_-]+$/.test(part));
}

export type Verdict =
  { kind: 'accepted'; id: string; name: string } | { kind: 'rejected' } | { kind: 'offline'; reason: string };

/** Demande à Discord l'application que ce jeton désigne. */
export async function validateToken(token: string, fetchImpl: typeof fetch = fetch): Promise<Verdict> {
  let response: Response;
  try {
    response = await fetchImpl('https://discord.com/api/v10/oauth2/applications/@me', {
      headers: { Authorization: `Bot ${token.trim()}`, 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(12_000),
    });
  } catch (err) {
    return { kind: 'offline', reason: (err as Error).message };
  }
  if (response.status === 401 || response.status === 403) return { kind: 'rejected' };
  if (!response.ok) return { kind: 'offline', reason: `HTTP ${response.status}` };
  try {
    const app = (await response.json()) as { id?: unknown; name?: unknown };
    if (typeof app.id !== 'string') return { kind: 'rejected' };
    return { kind: 'accepted', id: app.id, name: typeof app.name === 'string' ? app.name : '' };
  } catch {
    return { kind: 'offline', reason: 'réponse illisible' };
  }
}
