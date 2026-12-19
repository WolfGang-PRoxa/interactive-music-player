/**
 * Commande /broadcast — Changer le mode de diffusion (admin uniquement).
 */

import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import embeds from '../utils/embeds';
import perms from '../utils/permissions';
import broadcastManager from '../broadcast/BroadcastManager';
import type { Command } from '../types/command';

const command: Command = {
  data: new SlashCommandBuilder()
    .setContexts(InteractionContextType.Guild)
    .setName('broadcast')
    .setDescription('Configurer le mode de diffusion (admin uniquement)')
    .addStringOption((option) =>
      option
        .setName('mode')
        .setDescription('Mode de diffusion')
        .setRequired(true)
        .addChoices(
          { name: '🔊 Tout le monde — Musique pour tous', value: 'everyone' },
          { name: '🎧 Personnel — Salon privé temporaire', value: 'personal' },
        ),
    ),

  async execute(interaction) {
    // Vérifier les permissions admin
    if (!perms.isAdmin(interaction.member)) {
      return interaction.reply({
        embeds: [
          embeds.error('Permission refusée', 'Seuls les administrateurs peuvent modifier le mode de diffusion.'),
        ],
        ephemeral: true,
      });
    }

    // Option obligatoire, limitée à ces deux choix.
    const mode = interaction.options.getString('mode') as 'everyone' | 'personal';

    // Pour le mode personnel, vérifier que le bot peut gérer les salons
    if (mode === 'personal' && !perms.canManageChannels(interaction.guild)) {
      return interaction.reply({
        embeds: [
          embeds.error(
            'Permission bot manquante',
            "J'ai besoin de la permission **Gérer les salons** pour créer des salons vocaux temporaires.",
          ),
        ],
        ephemeral: true,
      });
    }

    broadcastManager.setMode(interaction.guildId, mode);

    // Informer le Dashboard web de la mise à jour
    try {
      const webServer = (require('../web/WebServer') as typeof import('../web/WebServer')).default;
      webServer.broadcastState(interaction.guildId);
    } catch (err) {
      // Ignorer
    }

    return interaction.reply({
      embeds: [embeds.broadcast(mode)],
    });
  },
};

export default command;
