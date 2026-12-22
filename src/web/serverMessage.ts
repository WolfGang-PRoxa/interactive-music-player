/** Un message pour le tableau de bord, prêt à partir. Son type vérifie que la page l'attend sous cette forme. */
import type { ServerMessage } from '../types/dashboard';

export function serverMessage(message: ServerMessage): string {
  return JSON.stringify(message);
}
