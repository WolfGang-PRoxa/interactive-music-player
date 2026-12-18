/**
 * Table de routage des messages WebSocket : type de message → handler.
 *
 * Ajouter un message se fait ici et dans le module concerné, sans toucher au
 * routeur lui-même.
 */

import * as configHandlers from './configHandlers';
import * as downloadHandlers from './downloadHandlers';
import * as guildHandlers from './guildHandlers';
import * as playbackHandlers from './playbackHandlers';
import * as queueHandlers from './queueHandlers';
import * as playlistHandlers from './playlistHandlers';
import * as qualityHandlers from './qualityHandlers';
import * as shareHandlers from './shareHandlers';
import * as tunnelHandlers from './tunnelHandlers';
import * as systemHandlers from './systemHandlers';
import type { Handler } from '../../../types/web';

/** Type de message → handler. */
const routes: Record<string, Handler> = {
  addPlaylistTrack: playlistHandlers.handleAddPlaylistTrack,
  addTrackToPlaylist: playlistHandlers.handleAddTrackToPlaylist,
  clearHistory: queueHandlers.handleClearHistory,
  clearQueue: queueHandlers.handleClearQueue,
  clientLog: systemHandlers.handleClientLog,
  configState: configHandlers.handleConfigState,
  configUpdate: configHandlers.handleConfigUpdate,
  createPlaylist: playlistHandlers.handleCreatePlaylist,
  deletePlaylist: playlistHandlers.handleDeletePlaylist,
  leaveGuild: guildHandlers.handleLeaveGuild,
  memoryStream: systemHandlers.handleMemoryStream,
  moveOrInsertTrack: queueHandlers.handleMoveOrInsertTrack,
  movePlaylistTrack: playlistHandlers.handleMovePlaylistTrack,
  insertTransition: playlistHandlers.handleInsertTransition,
  setTransitionTarget: playlistHandlers.handleSetTransitionTarget,
  pause: playbackHandlers.handlePause,
  play: playbackHandlers.handlePlay,
  playNow: queueHandlers.handlePlayNow,
  previous: playbackHandlers.handlePrevious,
  removeFromHistory: queueHandlers.handleRemoveFromHistory,
  removeTrack: queueHandlers.handleRemoveTrack,
  removeTrackFromPlaylist: playlistHandlers.handleRemoveTrackFromPlaylist,
  renamePlaylist: playlistHandlers.handleRenamePlaylist,
  reorderPlaylists: playlistHandlers.handleReorderPlaylists,
  requestState: systemHandlers.handleRequestState,
  requestTrackLoudness: qualityHandlers.handleRequestTrackLoudness,
  restartBot: systemHandlers.handleRestartBot,
  resume: playbackHandlers.handleResume,
  revokeControl: shareHandlers.handleRevokeControl,
  seek: playbackHandlers.handleSeek,
  selectChannel: guildHandlers.handleSelectChannel,
  sendInviteLink: shareHandlers.handleSendInviteLink,
  setActivePlaybackSource: playlistHandlers.handleSetActivePlaybackSource,
  setDefaultChannel: guildHandlers.handleSetDefaultChannel,
  setPlayMode: playbackHandlers.handleSetPlayMode,
  setTrackLoudness: qualityHandlers.handleSetTrackLoudness,
  requestTrackFormats: qualityHandlers.handleRequestTrackFormats,
  setTrackQuality: qualityHandlers.handleSetTrackQuality,
  admitGuest: shareHandlers.handleAdmitGuest,
  requestRight: shareHandlers.handleRequestRight,
  answerRightRequest: shareHandlers.handleAnswerRightRequest,
  muteRightRequests: shareHandlers.handleMuteRightRequests,
  tunnelState: tunnelHandlers.handleTunnelState,
  tunnelInstall: tunnelHandlers.handleTunnelInstall,
  tunnelMount: tunnelHandlers.handleTunnelMount,
  tunnelUnmount: tunnelHandlers.handleTunnelUnmount,
  shareControl: shareHandlers.handleShareControl,
  downloadTrack: downloadHandlers.handleDownloadTrack,
  shutdownBot: systemHandlers.handleShutdownBot,
  skip: playbackHandlers.handleSkip,
  startupFadeinConsumed: systemHandlers.handleStartupFadeinConsumed,
  startPlaybackSource: playbackHandlers.handleStartPlaybackSource,
  stop: playbackHandlers.handleStop,
  syncProgress: playbackHandlers.handleSyncProgress,
  toggleVoiceDetection: guildHandlers.handleToggleVoiceDetection,
  updateSettings: guildHandlers.handleUpdateSettings,
};

export default routes;
