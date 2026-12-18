/**
 * Ce que le bot ajoute aux objets de discord.js et de discord-player.
 *
 * La file d'un serveur (GuildQueue) porte l'état du mode personnel — une file
 * « virtuelle », jouée salon par salon —, celui des transitions et des
 * absences ; le client porte les gestionnaires de ducking et les commandes.
 */

import type { Readable } from 'stream';
import type { AudioPlayer } from '@discordjs/voice';
import type { Collection } from 'discord.js';
import type { Track } from 'discord-player';
import type { ChannelState, SavedTrack } from './data';

declare module 'discord-player' {
  // Mêmes paramètres que la déclaration de discord-player, sinon l'augmentation est refusée.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any
  interface GuildQueue<Meta = any> {
    /** Session de lecture du serveur (src/audio/PlaybackSession), posée sur le prototype. */
    readonly session: import('../audio/PlaybackSession').PlaybackSession;

    /** Salon vocal dont la file est en jeu (mode personnel : un par auditeur). */
    activeChannelId?: string | null;
    /** L'état laissé dans chaque salon, retrouvé au retour. */
    channelStates?: Record<string, ChannelState>;

    // Mode personnel : la file n'existe que sur le papier.
    virtualCurrentTrack?: SavedTrack | null;
    virtualTracks?: SavedTrack[];
    virtualHistory?: SavedTrack[];
    virtualProgressMs?: number;
    virtualIsPaused?: boolean;
    virtualIsPlaying?: boolean;
    virtualLastUpdated?: number;

    // Bascule vers la diffusion à tous.
    transitioningToEveryone?: boolean;
    transitionTrack?: Track | null;
    transitionTargetProgress?: number;
    transitionTimeout?: NodeJS.Timeout | null;
    isPendingTransition?: boolean;

    // Absence : le bot a quitté un salon vide.
    absentEmptyChannel?: boolean;
    frozenPositionMs?: number;
    frozenIsPlaying?: boolean;

    // Reprise après un redémarrage.
    restorePaused?: boolean;
    restoreProgress?: number;
    restoreShouldBePaused?: boolean;
    pendingStartupFadein?: { durationMs: number } | null;

    // Fondu enchaîné.
    isMixFadingOut?: boolean;
    mixAppliedTrackId?: string | null;

    trackStartedAt?: number;
    pauseOnNextTrack?: boolean;

    /** Lecteur muet qui garde la connexion vocale ouverte. */
    silencePlayer?: AudioPlayer | null;
    silenceStream?: Readable | null;
  }
}

declare module 'discord.js' {
  interface Client {
    commands: Collection<string, import('./command').Command>;
    duckingManagers: Map<string, import('../audio/DuckingManager').default>;
    setupDucking(guildId: string): void;
    cleanupDucking(guildId: string): void;
    startSilencePlayer(guildId: string): void;
    stopSilencePlayer(guildId: string): void;
    selectedGuildId?: string | null;
    selectedVoiceChannelId?: string | null;
    _lastStateSignature?: string;
  }
}
