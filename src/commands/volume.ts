/**
 * Commande /volume — Régler le volume de la musique.
 */

import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { useQueue } from 'discord-player';
import embeds from '../utils/embeds';
import perms from '../utils/permissions';
import database from '../database/Database';
import * as config from '../config';
import type { Command } from '../types/command';

const command: Command = {
  data: new SlashCommandBuilder()
    .setContexts(InteractionContextType.Guild)
    .setName('volume')
    .setDescription('Régler le volume de la musique')
    .addIntegerOption((option) =>
      option
        .setName('level')
        .setDescription('Niveau de volume (0-100)')
        .setRequired(true)
        .setMinValue(config.volume.min)
        .setMaxValue(config.volume.max),
    ),

  async execute(interaction) {
    if (!perms.isInVoiceChannel(interaction.member)) {
      return interaction.reply({
        embeds: [embeds.error('Non connecté', 'Vous devez être dans un salon vocal.')],
        ephemeral: true,
      });
    }

    const level = interaction.options.getInteger('level')!;
    const queue = useQueue(interaction.guildId);

    // Sauvegarder en base
    database.updateSettings(interaction.guildId, { baseVolume: level });

    // Appliquer au player si en cours de lecture
    if (queue && queue.isPlaying()) {
      queue.node.setVolume(level);
    }

    // Mettre à jour le VolumeController si disponible
    const duckingManager = interaction.client.duckingManagers?.get(interaction.guildId);
    if (duckingManager?.volumeController) {
      duckingManager.volumeController.setBaseVolume(level);
    }

    // Informer le Dashboard web de la mise à jour
    try {
      const webServer = (require('../web/WebServer') as typeof import('../web/WebServer')).default;
      webServer.broadcastState(interaction.guildId);
    } catch (err) {
      // Ignorer
    }

    return interaction.reply({
      embeds: [embeds.volume(level)],
    });
  },
};

export default command;
