import type { ChatInputCommandInteraction, SharedSlashCommand } from 'discord.js';

/** Une commande slash : sa déclaration pour Discord, et ce qu'elle fait. */
export interface Command {
  data: SharedSlashCommand;
  execute(interaction: ChatInputCommandInteraction): Promise<unknown>;
}
