/**
 * Permissions — Utilitaires de vérification des permissions.
 */

import { PermissionFlagsBits } from 'discord.js';

const permissions = {
  /**
   * Vérifie si un membre est administrateur du serveur.
   */
  isAdmin(member: import('discord.js').GuildMember): boolean {
    return member.permissions.has(PermissionFlagsBits.Administrator);
  },

  /**
   * Vérifie si un membre est dans un salon vocal.
   */
  isInVoiceChannel(member: import('discord.js').GuildMember): boolean {
    return !!member.voice.channel;
  },

  /**
   * Vérifie si le bot peut rejoindre et parler dans un salon vocal.
   */
  checkBotVoicePermissions(
    channel: import('discord.js').VoiceBasedChannel,
    guild: import('discord.js').Guild,
  ): { canJoin: boolean; canSpeak: boolean; missing: string[] } {
    const botMember = guild.members.me!;
    const permissions = channel.permissionsFor(botMember);
    const missing = [];

    const canJoin = permissions.has(PermissionFlagsBits.Connect);
    const canSpeak = permissions.has(PermissionFlagsBits.Speak);
    const canView = permissions.has(PermissionFlagsBits.ViewChannel);

    if (!canView) missing.push('Voir le salon');
    if (!canJoin) missing.push('Se connecter');
    if (!canSpeak) missing.push('Parler');

    return {
      canJoin: canJoin && canView,
      canSpeak,
      missing,
    };
  },

  /**
   * Vérifie si le bot peut gérer des salons (pour le mode personnel).
   */
  canManageChannels(guild: import('discord.js').Guild): boolean {
    return guild.members.me!.permissions.has(PermissionFlagsBits.ManageChannels);
  },
};

export default permissions;
