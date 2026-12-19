import type { ChatInputCommandInteraction, SharedSlashCommand } from 'discord.js';

/**
 * L'interaction que reçoit une commande : toujours sur un serveur.
 *
 * Les commandes ne sont déclarées que pour les serveurs
 * (`setContexts(InteractionContextType.Guild)`), et src/index écarte celles
 * qui arriveraient d'ailleurs : `guild`, `guildId` et `member` sont donc
 * toujours renseignés.
 */
export type CommandInteraction = ChatInputCommandInteraction<'cached'>;

/** Une commande slash : sa déclaration pour Discord, et ce qu'elle fait. */
export interface Command {
  data: SharedSlashCommand;
  execute(interaction: CommandInteraction): Promise<unknown>;
}
