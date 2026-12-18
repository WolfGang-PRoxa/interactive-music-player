import type { ChatInputCommandInteraction, SharedSlashCommand } from 'discord.js';

/**
 * L'interaction que reçoit une commande.
 *
 * Les commandes supposent un serveur : `guild`, `guildId` et `member` y sont
 * lus sans vérification. Rien ne les empêche pourtant d'arriver en message
 * privé (elles sont déclarées globalement, sans restriction de contexte) :
 * elles y échouent alors, et src/index répond par un message d'erreur.
 * Comportement d'avant la conversion, gardé tel quel.
 */
export type CommandInteraction = ChatInputCommandInteraction<'cached'>;

/** Une commande slash : sa déclaration pour Discord, et ce qu'elle fait. */
export interface Command {
  data: SharedSlashCommand;
  execute(interaction: CommandInteraction): Promise<unknown>;
}
