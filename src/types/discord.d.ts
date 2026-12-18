/**
 * Ce que le bot ajoute aux objets de discord.js et de discord-player.
 *
 * La file d'un serveur (GuildQueue) porte l'état du mode personnel — une file
 * « virtuelle », jouée salon par salon —, celui des transitions et des
 * absences ; le client porte les gestionnaires de ducking et les commandes.
 */

import type { Collection } from 'discord.js';
import type { SessionState } from '../audio/PlaybackSession';

declare module 'discord-player' {
  /** Filtres FFmpeg ajoutés au démarrage du bot (src/index). */
  interface QueueFilters {
    /** Étouffement du morceau sortant pendant un enchaînement. */
    muffled?: boolean;
    /** Vitesses de lecture (`speed_1_25`…). */
    [speed: `speed_${string}`]: boolean | undefined;
  }

  // Mêmes paramètres que la déclaration de discord-player, sinon l'augmentation est refusée.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any
  interface GuildQueue<Meta = any> extends SessionState {
    /**
     * Session de lecture du serveur (src/audio/PlaybackSession), posée sur le
     * prototype ; ses champs (SessionState) se lisent aussi sur la file.
     */
    readonly session: import('../audio/PlaybackSession').PlaybackSession;

    /** Reprise après un redémarrage : fondu d'entrée à jouer au premier morceau. */
    pendingStartupFadein?: { durationMs: number } | null;
  }
}

declare module 'discord.js' {
  interface Client {
    commands: Collection<string, import('./command').Command>;
    duckingManagers: Map<string, import('../audio/DuckingManager').default>;
    /** Posés par src/index au démarrage ; absents avant. */
    setupDucking?(guildId: string): void;
    cleanupDucking?(guildId: string): void;
    startSilencePlayer?(queue: import('discord-player').GuildQueue): void;
    stopSilencePlayer?(queue: import('discord-player').GuildQueue): void;
    selectedGuildId?: string | null;
    selectedVoiceChannelId?: string | null;
    _lastStateSignature?: string;
  }
}
