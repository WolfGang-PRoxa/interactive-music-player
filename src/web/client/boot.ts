/**
 * boot — Met en route les modules du tableau de bord.
 *
 * Importer un module ne fait que définir ce qu'il fournit ; ce qui agit sur la
 * page (abonnements, premiers rendus) attend son `init()`. L'ordre des appels
 * est donc écrit ici, et ne dépend pas de qui importe qui.
 *
 * app.ts vient après : il suppose tout le reste en place. Voir main.ts.
 */
import { start as startTranslations } from './translations';
import { linkBot, theme } from './headBridge';
import { controls } from './controls';
import { onLanguageChange } from './state';
import { store } from './store';
import { sendWS } from './websocket';
import { refreshDocsLanguage } from './docs';
import { refreshChangelogLanguage } from './changelog';
import { clearThemeBlend } from './themeBlend';
import { refreshDeviceModeHint } from './settingsModal';
import { updatePlaylistsUI } from './playlists';
import { updateHistoryUI, updateQueueUI, updateSpeakersUI } from './queue';
import { refreshDrawerLabels } from './drawer';
import { refreshMemoryBreakdown } from './memoryBreakdown';
import { refreshDownloadTarget } from './downloadTarget';
import { refreshShuffleHint } from './shuffleHint';
import { start as startPlayer } from './player';
import { start as startMediaSession } from './mediaSession';
import { start as startSpeedPad } from './speedPad';
import { start as startSharedControl } from './sharedControl';
import { start as startQualityMenu } from './qualityMenu';
import { start as startLoginGate } from './loginGate';
import { start as startOutputLevel } from './outputLevel';
import { start as startQueue } from './queue';
import { start as startPlaylistTabsScroll } from './playlistTabsScroll';
import { start as startScrollFade } from './scrollFade';
import { start as startAccount } from './account';
import { start as startSyncAccount } from './syncAccount';
import { start as startShareTunnel } from './shareTunnel';
import { start as startBotConfig } from './botConfig';
import { start as startScrollLock } from './scrollLock';
import { start as startVideo } from './video';
import { start as startParticlePath } from './particlePath';
import { start as startFaviconAnimator } from './faviconAnimator';
import { start as startHeaderButtonAnimations } from './headerButtonAnimations';
import { start as startThemeBlend } from './themeBlend';
import { start as startGithubMenu } from './githubMenu';
import { start as startDrawer } from './drawer';
import { start as startDrawerWidgets } from './drawerWidgets';
import { start as startTouchDrawers } from './touchDrawers';
import { start as startVersions } from './versions';
import { start as startDocs } from './docs';
import { start as startChangelog } from './changelog';
import { start as startDesktop } from './desktop';
import { start as startProblems } from './problems';
import { start as startShortcuts } from './shortcuts';
import { start as startDragPreview } from './dragPreview';
import { start as startTouchDragDrop } from './touchDragDrop';
import { start as startSearchHistory } from './searchHistory';
import { start as startDownloadTarget } from './downloadTarget';
import { start as startShuffleHint } from './shuffleHint';
import type { ThemePole } from './theme';

void startTranslations();
startPlayer();
startMediaSession();
startSpeedPad();
startSharedControl();
startQualityMenu();
startLoginGate();
startOutputLevel();
startQueue();
startPlaylistTabsScroll();
startScrollFade();
startAccount();
startSyncAccount();
startShareTunnel();
startBotConfig();
startScrollLock();
startVideo();
startParticlePath();
startFaviconAnimator();
startHeaderButtonAnimations();
startThemeBlend();
startGithubMenu();
startDrawer();
startDrawerWidgets();
startTouchDrawers();
startVersions();
startDocs();
startChangelog();
startDesktop();
startProblems();
startShortcuts();
startDragPreview();
startTouchDragDrop();
startSearchHistory();
startDownloadTarget();
startShuffleHint();

// Ce que l'en-tête (head.ts), chargé avant tout le reste, ne pouvait pas
// encore atteindre : la liaison avec le bot, et ce que le thème repeint.
linkBot({ isOpen: () => store.socket?.readyState === WebSocket.OPEN, send: sendWS });
theme.paintWith({
  applyAppearance: (pole: ThemePole) => controls.applyThemeAppearance?.(pole),
  clearBlend: clearThemeBlend,
});

// Les libellés construits par le code, à redessiner quand la langue change.
for (const redraw of [
  () => refreshDeviceModeHint?.(),
  updatePlaylistsUI,
  updateQueueUI,
  updateHistoryUI,
  updateSpeakersUI,
  refreshDrawerLabels,
  refreshMemoryBreakdown,
  refreshDownloadTarget,
  refreshShuffleHint,
  // La documentation et le journal viennent du serveur, dans la langue
  // choisie : ils se rechargent à part, sans retarder la traduction du reste.
  () => void refreshDocsLanguage().catch(() => {}),
  () => void refreshChangelogLanguage().catch(() => {}),
])
  onLanguageChange(redraw);
