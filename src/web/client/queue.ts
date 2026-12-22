import { byId } from './dom';
import { getActivePlaylistTabId } from './playlists';
import { applyRequalifyState, attachQualityMenu, refreshTrackQualityMenu, setupRequalifyLayer } from './qualityMenu';
import { showToast } from './settingsModal';
import { t } from './state';
import { store } from './store';
import { buildTransitionRow, isTransition, transitionLeavingHome, transitionSignature } from './transitions';
import { sendWS } from './websocket';
import type { DragData } from './types';

/** Où ranger un fichier déposé ; le sélecteur d'ajout en décide à défaut. */
interface UploadTarget {
  target?: string;
  playlistId?: string;
}

/** Réponse à un envoi : statut 0 quand le réseau a coupé. */
interface UploadAnswer {
  status: number;
  data: { next?: number; expected?: number } | null;
}

export function resetListDisplacement(container: HTMLElement, itemSelector: string) {
  if (!container) return;
  const items = container.querySelectorAll<HTMLElement>(itemSelector);
  items.forEach((item) => {
    item.style.transform = '';
    item.classList.remove('drag-over-above', 'drag-over-below');
  });
}

export function clearAllDragIndicators() {
  store.activeDragData = null;
  document.body.classList.remove('is-dragging-active');
  const queueContainer = byId('playlist-queue-container');
  const playlistContainer = document.getElementById('playlist-tracks-list');
  if (queueContainer) resetListDisplacement(queueContainer, '.queue-item');
  if (playlistContainer) resetListDisplacement(playlistContainer, '.playlist-track-item');
  document
    .querySelectorAll<HTMLElement>('.is-dragging, .drag-over-above, .drag-over-below, .drag-over, .drag-over-empty')
    .forEach((el) => {
      el.classList.remove('is-dragging', 'drag-over-above', 'drag-over-below', 'drag-over', 'drag-over-empty');
      el.style.transform = '';
    });
}

export function updateListDisplacementPreview(
  container: HTMLElement,
  itemSelector: string,
  draggedData: DragData | null,
  clientY: number,
) {
  if (!container) return null;
  const items = Array.from(container.querySelectorAll<HTMLElement>(itemSelector));
  if (items.length === 0) return null;

  let targetIndex = items.length;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const rect = item.getBoundingClientRect();
    const currentTransform = item.style.transform;
    let translateY = 0;
    if (currentTransform && currentTransform.includes('translateY')) {
      const match = currentTransform.match(/translateY\(([-0-9.]+)px\)/);
      if (match) translateY = parseFloat(match[1]);
    }
    const originalTop = rect.top - translateY;
    const originalHeight = rect.height;
    const originalMid = originalTop + originalHeight / 2;

    if (clientY < originalMid) {
      targetIndex = i;
      break;
    }
  }

  const fromIndex =
    draggedData && draggedData.sourceContainerId === container.id && typeof draggedData.fromIndex === 'number'
      ? draggedData.fromIndex
      : null;

  const firstItem = items[0];
  const itemHeight = firstItem ? firstItem.getBoundingClientRect().height + 10 : 52;

  items.forEach((item, i) => {
    item.classList.remove('drag-over-above', 'drag-over-below');

    if (fromIndex !== null && i === fromIndex) {
      item.style.transform = '';
      return;
    }

    let offsetY = 0;

    if (fromIndex !== null) {
      if (fromIndex < targetIndex && i > fromIndex && i < targetIndex) {
        offsetY = -itemHeight;
      } else if (fromIndex > targetIndex && i >= targetIndex && i < fromIndex) {
        offsetY = itemHeight;
      }
    } else {
      if (i >= targetIndex) {
        offsetY = itemHeight;
      }
    }

    item.style.transform = offsetY ? `translateY(${offsetY}px)` : '';
  });

  if (items.length > 0) {
    if (targetIndex < items.length) {
      items[targetIndex].classList.add('drag-over-above');
    } else {
      items[items.length - 1].classList.add('drag-over-below');
    }
  }

  return targetIndex;
}

export function hasDragType(e: DragEvent, type: string) {
  if (!e.dataTransfer || !e.dataTransfer.types) return false;
  return Array.from(e.dataTransfer.types).includes(type);
}

export function isFileDrag(e: DragEvent) {
  return hasDragType(e, 'Files');
}

export function handleFileUpload(file: File, extraData: UploadTarget = {}) {
  const mediaExtensions = [
    'mp3',
    'flac',
    'wav',
    'ogg',
    'm4a',
    'opus',
    'aac',
    'wma',
    'mp4',
    'webm',
    'mkv',
    'avi',
    'mov',
    'flv',
    'm4v',
    '3gp',
    'ogv',
    'wmv',
  ];
  const extension = file.name.split('.').pop()!.toLowerCase();
  if (!file.type.startsWith('audio/') && !file.type.startsWith('video/') && !mediaExtensions.includes(extension)) {
    showToast('Format de fichier non supporté. Veuillez sélectionner un fichier audio ou vidéo.');
    return;
  }

  const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
  showToast(`Envoi de "${file.name}" (${sizeMb} Mo)...`);

  const state = store.state || {};
  const guildId = state.guildId || '';
  const guildSelectEl = byId<HTMLSelectElement>('guild-select');
  const voiceChannelId = (guildSelectEl ? guildSelectEl.value : '') || state.selectedVoiceChannelId || '';

  const addTargetSelect = byId<HTMLSelectElement>('add-target-select');
  const chosenTarget = extraData.target || (addTargetSelect ? addTargetSelect.value : 'queue');

  let playlistId = extraData.playlistId || '';
  let target = extraData.target || 'queue';

  if (!extraData.playlistId && !extraData.target) {
    if (chosenTarget === 'playlist') {
      target = 'playlist';
      playlistId = getActivePlaylistTabId() || '';
    } else if (chosenTarget === 'play') {
      target = 'play';
    }
  }

  const defaultPlaylistName = t('default_playlist_name') || 'Ma Playlist';

  const url = `/api/upload?guildId=${encodeURIComponent(guildId)}&voiceChannelId=${encodeURIComponent(voiceChannelId)}&playlistId=${encodeURIComponent(playlistId)}&target=${encodeURIComponent(target)}&defaultPlaylistName=${encodeURIComponent(defaultPlaylistName)}`;

  const toast = (message: string) => {
    showToast(message);
  };

  let lastNotifiedPercent = -1;
  const progress = (sent: number) => {
    const percent = Math.round((sent / file.size) * 100);
    if (percent % 20 === 0 && percent !== lastNotifiedPercent && percent < 100) {
      lastNotifiedPercent = percent;
      toast(`Transfert de "${file.name}" : ${percent}%`);
    }
  };

  /*
   * Une requête, rendue en promesse : le statut et la réponse lue, sans
   * jamais rejeter — une coupure réseau est un statut 0, que l'appelant
   * traite comme les autres.
   */
  const post = (address: string, body: Blob | null, offset: number) =>
    new Promise<UploadAnswer>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', address, true);
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
      xhr.upload.onprogress = (e: ProgressEvent) => {
        if (e.lengthComputable) progress(offset + e.loaded);
      };
      xhr.onload = () => {
        let data = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch (e) {
          /* réponse non JSON */
        }
        resolve({ status: xhr.status, data });
      };
      xhr.onerror = () => resolve({ status: 0, data: null });
      xhr.send(body);
    });

  const done = (ok: boolean, network?: boolean) => {
    if (ok) toast(`Fichier "${file.name}" envoyé avec succès !`);
    else toast(network ? 'Erreur réseau lors du transfert du fichier' : 'Erreur lors du transfert du fichier');
  };

  /*
   * En morceaux au-delà de 64 Mo.
   *
   * Derrière un tunnel Cloudflare, une requête ne passe pas au-delà de
   * 100 Mo : le tunnel répond 413 avant même que le bot ne la voie. Découper
   * garde la limite du bot (`MAX_UPLOAD_MB`) entière, et une coupure ne
   * coûte plus que le morceau en cours. En dessous, un seul envoi, comme
   * toujours.
   */
  const CHUNK_BYTES = 64 * 1024 * 1024;

  if (file.size <= CHUNK_BYTES) {
    post(url, file, 0).then(({ status }) => done(status === 200, status === 0));
    return;
  }

  const bytes = new Uint8Array(16);
  if (typeof window.crypto?.getRandomValues === 'function') window.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  const uploadId = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const total = Math.ceil(file.size / CHUNK_BYTES);

  (async () => {
    let index = 0;
    let failures = 0;
    while (index < total) {
      const start = index * CHUNK_BYTES;
      const chunkUrl = `${url}&uploadId=${uploadId}&chunk=${index}&chunks=${total}`;
      const { status, data } = await post(chunkUrl, file.slice(start, start + CHUNK_BYTES), start);

      if (status === 200) {
        failures = 0;
        if (index === total - 1) return done(true);
        index = data?.next !== undefined && Number.isInteger(data.next) ? data.next : index + 1;
        continue;
      }

      // Le serveur attend un autre morceau — perdu en route, ou transfert
      // oublié par un redémarrage : on reprend là où il en est.
      if (status === 409 && data?.expected !== undefined && Number.isInteger(data.expected)) {
        index = data.expected;
        if (++failures > 5) return done(false, false);
        continue;
      }

      // Une coupure réseau se retente, un refus franc (413, 415…) non.
      if (status === 0 && ++failures <= 3) {
        await new Promise((r) => setTimeout(r, 1000 * failures));
        continue;
      }
      return done(false, status === 0);
    }
  })();
}

export function handleDroppedFiles(fileList: FileList | File[], extraData: UploadTarget = {}) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;
  files.forEach((file) => handleFileUpload(file, extraData));
  if (files.length > 1) {
    showToast(`${files.length} fichiers envoyés à la file d'attente.`);
  }
}

export function initCardsDragAndDrop() {
  const searchCard = byId('search-card');
  if (searchCard && !searchCard._dragBound) {
    searchCard._dragBound = true;
    searchCard.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      searchCard.classList.add('dragover');
    });

    searchCard.addEventListener('dragleave', () => {
      searchCard.classList.remove('dragover');
    });

    searchCard.addEventListener('drop', (e) => {
      e.preventDefault();
      searchCard.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleDroppedFiles(e.dataTransfer.files);
      }
    });
  }

  const playerCard = byId('player-card');
  if (playerCard && !playerCard._dragBound) {
    playerCard._dragBound = true;
    playerCard.addEventListener('dragover', (e) => {
      if (hasDragType(e, 'application/json') || isFileDrag(e) || store.activeDragData) {
        e.preventDefault();
        playerCard.classList.add('dragover');
      }
    });

    playerCard.addEventListener('dragleave', () => {
      playerCard.classList.remove('dragover');
    });

    playerCard.addEventListener('drop', (e) => {
      e.preventDefault();
      playerCard.classList.remove('dragover');

      if (isFileDrag(e) && e.dataTransfer!.files.length > 0) {
        handleDroppedFiles(e.dataTransfer!.files);
        return;
      }

      try {
        const dragDataStr = e.dataTransfer!.getData('application/json');
        let dragData = null;
        if (dragDataStr) {
          try {
            dragData = JSON.parse(dragDataStr);
          } catch (err) {}
        }
        if (!dragData) dragData = store.activeDragData;
        // Un aiguillage ne quitte pas la playlist qui le porte : il y
        // désigne une position entre deux titres, et n'en a aucune ici.
        if (transitionLeavingHome(dragData, 'queue')) return;
        if (dragData && dragData.url) {
          sendWS({ type: 'playNow', data: { url: dragData.url } });
        }
      } catch (err) {
        console.error('[PlayerCardDrop] Error:', err);
      }
    });
  }

  const nowPlayingThumbnail = byId('now-playing-thumbnail');
  if (nowPlayingThumbnail && !nowPlayingThumbnail._dragBound) {
    nowPlayingThumbnail._dragBound = true;
    nowPlayingThumbnail.addEventListener('dragstart', (e) => {
      const state = store.state || {};
      if (state.currentTrack && state.currentTrack.url) {
        nowPlayingThumbnail.classList.add('is-dragging');
        document.body.classList.add('is-dragging-active');
        store.activeDragData = {
          source: 'nowplaying',
          url: state.currentTrack.url,
          title: state.currentTrack.title,
          author: state.currentTrack.author,
          duration: state.currentTrack.duration,
          thumbnail: state.currentTrack.thumbnail,
        };
        e.dataTransfer!.setData('application/json', JSON.stringify(store.activeDragData));
        e.dataTransfer!.effectAllowed = 'copy';
      }
    });

    nowPlayingThumbnail.addEventListener('dragend', () => {
      nowPlayingThumbnail.classList.remove('is-dragging');
      document.body.classList.remove('is-dragging-active');
      store.activeDragData = null;
      clearAllDragIndicators();
    });
  }
  const queueCard = byId('queue-card');
  if (queueCard && !queueCard._dragBound) {
    queueCard._dragBound = true;
    queueCard.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      queueCard.classList.add('drag-over');
    });

    queueCard.addEventListener('dragleave', (e) => {
      const rect = queueCard.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        queueCard.classList.remove('drag-over');
      }
    });

    queueCard.addEventListener('drop', (e) => {
      if ((e.target as HTMLElement).closest<HTMLElement>('#playlist-queue-container')) return;
      e.preventDefault();
      queueCard.classList.remove('drag-over');

      if (isFileDrag(e) && e.dataTransfer!.files.length > 0) {
        handleDroppedFiles(e.dataTransfer!.files);
        return;
      }

      try {
        const dragDataStr = e.dataTransfer!.getData('application/json');
        let dragData = null;
        if (dragDataStr) {
          try {
            dragData = JSON.parse(dragDataStr);
          } catch (err) {}
        }
        if (!dragData) dragData = store.activeDragData;
        // Un aiguillage ne quitte pas la playlist qui le porte : il y
        // désigne une position entre deux titres, et n'en a aucune ici.
        if (transitionLeavingHome(dragData, 'queue')) return;

        const logMsg = `[DragDrop QueueCard] Drop received on the pending queue card. Track: "${dragData ? dragData.title : 'unknown'}"`;
        console.log(logMsg);
        sendWS({ type: 'clientLog', data: { source: 'DragDrop-QueueCard', message: logMsg } });

        if (!dragData || !dragData.source) return;

        const curState = store.state || {};
        const queueLen = curState.queue ? curState.queue.length : 0;

        if (dragData.source === 'history' || dragData.source === 'nowplaying' || dragData.source === 'playlist_track') {
          if (dragData.url) {
            sendWS({
              type: 'moveOrInsertTrack',
              data: {
                source: dragData.source,
                url: dragData.url,
                toIndex: queueLen,
              },
            });
          }
        }
      } catch (err) {
        console.error('[QueueCardDrop] Error:', err);
      }
    });
  }
}

export function updateQueueUI() {
  const playlistQueueContainer = byId('playlist-queue-container');
  const btnClearQueue = byId<HTMLButtonElement>('btn-clear-queue');
  const state = store.state;
  if (!playlistQueueContainer) return;

  initCardsDragAndDrop();

  if (!playlistQueueContainer._dragListenersAttached) {
    playlistQueueContainer._dragListenersAttached = true;

    playlistQueueContainer.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

      updateListDisplacementPreview(playlistQueueContainer, '.queue-item', store.activeDragData, e.clientY);
    });

    playlistQueueContainer.addEventListener('dragleave', (e) => {
      const rect = playlistQueueContainer.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        resetListDisplacement(playlistQueueContainer, '.queue-item');
        playlistQueueContainer.classList.remove('drag-over', 'drag-over-empty');
      }
    });

    playlistQueueContainer.addEventListener('drop', (e) => {
      e.preventDefault();
      const rawInsertionIndex = updateListDisplacementPreview(
        playlistQueueContainer,
        '.queue-item',
        store.activeDragData,
        e.clientY,
      );

      resetListDisplacement(playlistQueueContainer, '.queue-item');
      clearAllDragIndicators();

      if (isFileDrag(e) && e.dataTransfer!.files.length > 0) {
        handleDroppedFiles(e.dataTransfer!.files);
        return;
      }

      try {
        const dragDataStr = e.dataTransfer!.getData('application/json');
        let dragData = null;
        if (dragDataStr) {
          try {
            dragData = JSON.parse(dragDataStr);
          } catch (err) {}
        }
        if (!dragData) dragData = store.activeDragData;
        // Un aiguillage ne quitte pas la playlist qui le porte : il y
        // désigne une position entre deux titres, et n'en a aucune ici.
        if (transitionLeavingHome(dragData, 'queue')) return;

        const logMsg = `[DragDrop Queue] Drop received on the pending queue. Track: "${dragData ? dragData.title : 'unknown'}" (source: ${dragData ? dragData.source : 'none'})`;
        console.log(logMsg);
        sendWS({ type: 'clientLog', data: { source: 'DragDrop-Queue', message: logMsg } });

        if (!dragData || !dragData.source) return;

        const curState = store.state || {};
        const queueLen = curState.queue ? curState.queue.length : 0;

        const finalTargetIdx = typeof rawInsertionIndex === 'number' ? rawInsertionIndex : queueLen;

        if (dragData.source === 'queue') {
          const fromIndex = dragData.fromIndex;
          const finalIndex = finalTargetIdx > fromIndex ? finalTargetIdx - 1 : finalTargetIdx;
          if (finalIndex !== fromIndex && typeof fromIndex === 'number') {
            sendWS({
              type: 'moveOrInsertTrack',
              data: {
                source: 'queue',
                fromIndex: fromIndex,
                toIndex: finalIndex,
              },
            });
          }
        } else if (
          dragData.source === 'history' ||
          dragData.source === 'nowplaying' ||
          dragData.source === 'playlist_track'
        ) {
          if (dragData.url) {
            sendWS({
              type: 'moveOrInsertTrack',
              data: {
                source: dragData.source,
                url: dragData.url,
                toIndex: finalTargetIdx,
              },
            });
          }
        }
      } catch (err) {
        console.error('[QueueDrop] Error:', err);
      }
    });
  }

  const queueStructJson =
    JSON.stringify(
      (state.queue || []).map((t) => ({ title: t.title, url: t.url, duration: t.duration, thumbnail: t.thumbnail })),
    ) + transitionSignature(state.queue || []);
  if (playlistQueueContainer._lastQueueStructJson !== queueStructJson) {
    playlistQueueContainer._lastQueueStructJson = queueStructJson;
    playlistQueueContainer.innerHTML = '';
    if (state.queue && state.queue.length > 0) {
      state.queue.forEach((track, index) => {
        if (isTransition(track)) {
          playlistQueueContainer.appendChild(buildTransitionRow(track, { id: 'queue' }, index));
          return;
        }

        const item = document.createElement('div');
        item.className = 'queue-item';
        item.setAttribute('draggable', 'true');
        item.setAttribute('data-index', String(index));

        const fillBar = document.createElement('div');
        fillBar.className = 'preload-fill-bar';
        fillBar.style.width = '100%';
        fillBar.style.transform = 'scaleX(0)';
        item.appendChild(fillBar);

        const playbackBar = document.createElement('div');
        playbackBar.className = 'playback-fill-bar';
        playbackBar.style.width = '100%';
        playbackBar.style.transform = 'scaleX(0)';
        item.appendChild(playbackBar);

        setupRequalifyLayer(item);
        attachQualityMenu(
          item,
          () => (store.state.queue || [])[index],
          () => ({ container: 'queue', index }),
        );

        item.addEventListener('dragstart', (e) => {
          item.classList.add('is-dragging');
          document.body.classList.add('is-dragging-active');
          store.activeDragData = {
            sourceContainerId: 'playlist-queue-container',
            fromIndex: index,
            source: 'queue',
            url: track.url,
            title: track.title,
            author: track.author,
            duration: track.duration,
            thumbnail: track.thumbnail,
          };
          e.dataTransfer!.setData('application/json', JSON.stringify(store.activeDragData));
          if (track.url) {
            e.dataTransfer!.setData('text/plain', track.url);
          }
          e.dataTransfer!.effectAllowed = 'copyMove';
        });

        item.addEventListener('dragend', () => {
          item.classList.remove('is-dragging');
          document.body.classList.remove('is-dragging-active');
          store.activeDragData = null;
          clearAllDragIndicators();
        });

        const leftArea = document.createElement('div');
        leftArea.className = 'queue-item-left';

        const idxSpan = document.createElement('span');
        idxSpan.className = 'queue-index';
        idxSpan.textContent = `#${index + 1}`;
        leftArea.appendChild(idxSpan);

        if (track.thumbnail) {
          const thumbImg = document.createElement('img');
          thumbImg.className = 'queue-thumbnail';
          thumbImg.src = track.thumbnail;
          thumbImg.alt = 'Cover';
          thumbImg.setAttribute('draggable', 'false');
          leftArea.appendChild(thumbImg);
        }

        const titleSpan = document.createElement('span');
        titleSpan.className = 'queue-title';
        titleSpan.textContent = track.title ?? null;
        titleSpan.dataset.tooltip = track.title;
        leftArea.appendChild(titleSpan);

        const rightArea = document.createElement('div');
        rightArea.className = 'queue-item-right';

        const durSpan = document.createElement('span');
        durSpan.className = 'queue-duration';
        durSpan.textContent = track.duration ?? null;
        rightArea.appendChild(durSpan);

        const playNowBtn = document.createElement('button');
        playNowBtn.dataset.perm = 'queue.playNow';
        playNowBtn.className = 'queue-play-now-btn';
        playNowBtn.dataset.tooltip = t('tooltip_play_now') || 'Jouer maintenant';
        playNowBtn.dataset.i18nTooltip = 'tooltip_play_now';
        playNowBtn.innerHTML = `
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                    </svg>
                `;
        playNowBtn.addEventListener('click', () => {
          sendWS({
            type: 'playNow',
            data: { url: track.url },
          });
        });
        rightArea.appendChild(playNowBtn);

        const deleteBtn = document.createElement('button');
        deleteBtn.dataset.perm = 'queue.remove';
        deleteBtn.className = 'queue-remove-btn';
        deleteBtn.dataset.tooltip = t('tooltip_delete_from_queue') || 'Supprimer de la file';
        deleteBtn.dataset.i18nTooltip = 'tooltip_delete_from_queue';
        deleteBtn.innerHTML = `
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon-trash">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                `;
        deleteBtn.addEventListener('click', () => {
          sendWS({
            type: 'removeTrack',
            data: { index },
          });
        });
        rightArea.appendChild(deleteBtn);

        item.appendChild(leftArea);
        item.appendChild(rightArea);
        playlistQueueContainer.appendChild(item);
      });
    } else {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'no-tracks';
      emptyDiv.textContent = t('queue_empty') || "File d'attente vide";
      emptyDiv.setAttribute('data-i18n', 'queue_empty');
      playlistQueueContainer.appendChild(emptyDiv);
    }

    if (btnClearQueue) {
      btnClearQueue.disabled = !(state.queue && state.queue.length > 0);
    }
  }

  // Mise à jour en place des barres de préchargement (sans reconstruction du DOM)
  if (state.queue && state.queue.length > 0) {
    const items = playlistQueueContainer.querySelectorAll<HTMLElement>('.queue-item');
    state.queue.forEach((track, i) => {
      const item = items[i];
      if (!item) return;
      const fillBar = item.querySelector<HTMLElement>('.preload-fill-bar');
      const isPreloaded = !!track.isPreloaded;
      const isPreloading = !!track.isPreloading;
      const fillPct = isPreloaded ? 100 : track.preloadProgress || 0;

      if (fillBar) {
        const safeScale = Math.max(0.0001, fillPct / 100);
        fillBar.style.width = '100%';
        fillBar.style.transform = `scaleX(${fillPct / 100})`;
        fillBar.style.setProperty('--progress-scale', String(safeScale));
      }
      item.classList.toggle('is-preloaded', isPreloaded);
      item.classList.toggle('is-preloading', isPreloading);
      applyRequalifyState(item, track);
    });
  }

  refreshTrackQualityMenu();
}

export function updateHistoryUI() {
  const playlistHistoryContainer = byId('playlist-history-container');
  const btnClearHistory = byId<HTMLButtonElement>('btn-clear-history');
  const state = store.state;
  if (!playlistHistoryContainer) return;

  const historyStructJson = JSON.stringify(
    (state.history || []).map((t) => ({ title: t.title, url: t.url, duration: t.duration, thumbnail: t.thumbnail })),
  );
  if (playlistHistoryContainer._lastHistoryStructJson !== historyStructJson) {
    playlistHistoryContainer._lastHistoryStructJson = historyStructJson;
    playlistHistoryContainer.innerHTML = '';
    if (state.history && state.history.length > 0) {
      state.history.forEach((track, index) => {
        const item = document.createElement('div');
        item.className = 'history-item';
        item.setAttribute('draggable', 'true');

        const fillBar = document.createElement('div');
        fillBar.className = 'preload-fill-bar';
        fillBar.style.width = '100%';
        fillBar.style.transform = 'scaleX(0)';
        item.appendChild(fillBar);

        setupRequalifyLayer(item);
        attachQualityMenu(item, () => (store.state.history || [])[index]);

        item.addEventListener('dragstart', (e) => {
          item.classList.add('is-dragging');
          document.body.classList.add('is-dragging-active');
          store.activeDragData = {
            source: 'history',
            url: track.url,
            title: track.title,
            author: track.author,
            duration: track.duration,
            thumbnail: track.thumbnail,
          };
          e.dataTransfer!.setData('application/json', JSON.stringify(store.activeDragData));
          if (track.url) {
            e.dataTransfer!.setData('text/plain', track.url);
          }
          e.dataTransfer!.effectAllowed = 'copy';

          const logMsg = `[DragStart History] Drag started: "${track.title}" (${track.url})`;
          console.log(logMsg);
          sendWS({ type: 'clientLog', data: { source: 'DragDrop-History', message: logMsg } });
        });

        item.addEventListener('dragend', () => {
          item.classList.remove('is-dragging');
          document.body.classList.remove('is-dragging-active');
          store.activeDragData = null;
          clearAllDragIndicators();
        });

        const leftArea = document.createElement('div');
        leftArea.className = 'history-item-left';

        if (track.thumbnail) {
          const thumbImg = document.createElement('img');
          thumbImg.className = 'history-thumbnail';
          thumbImg.src = track.thumbnail;
          thumbImg.alt = 'Cover';
          thumbImg.setAttribute('draggable', 'false');
          leftArea.appendChild(thumbImg);
        }

        const titleSpan = document.createElement('span');
        titleSpan.className = 'history-title';
        titleSpan.textContent = track.title ?? null;
        titleSpan.dataset.tooltip = track.title;
        leftArea.appendChild(titleSpan);

        const rightArea = document.createElement('div');
        rightArea.className = 'history-item-right';

        const durSpan = document.createElement('span');
        durSpan.className = 'history-duration';
        durSpan.textContent = track.duration ?? null;
        rightArea.appendChild(durSpan);

        const playNowBtn = document.createElement('button');
        playNowBtn.dataset.perm = 'queue.playNow';
        playNowBtn.className = 'queue-play-now-btn';
        playNowBtn.dataset.tooltip = t('tooltip_play_now') || 'Jouer maintenant';
        playNowBtn.dataset.i18nTooltip = 'tooltip_play_now';
        playNowBtn.innerHTML = `
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                    </svg>
                `;
        playNowBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          sendWS({
            type: 'playNow',
            data: { url: track.url },
          });
        });
        rightArea.appendChild(playNowBtn);

        const deleteBtn = document.createElement('button');
        deleteBtn.dataset.perm = 'queue.history';
        deleteBtn.className = 'queue-remove-btn';
        deleteBtn.dataset.tooltip = t('tooltip_delete_from_history') || "Supprimer de l'historique";
        deleteBtn.dataset.i18nTooltip = 'tooltip_delete_from_history';
        deleteBtn.innerHTML = `
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon-trash">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                `;
        deleteBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          sendWS({
            type: 'removeFromHistory',
            data: { index },
          });
        });
        rightArea.appendChild(deleteBtn);

        item.appendChild(leftArea);
        item.appendChild(rightArea);
        playlistHistoryContainer.appendChild(item);
      });
    } else {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'no-tracks';
      emptyDiv.textContent = t('no_history_tracks') || 'Historique vide';
      emptyDiv.setAttribute('data-i18n', 'no_history_tracks');
      playlistHistoryContainer.appendChild(emptyDiv);
    }

    if (btnClearHistory) {
      btnClearHistory.disabled = !(state.history && state.history.length > 0);
    }
  }

  // Mise à jour en place des barres de préchargement (sans reconstruction du DOM)
  if (state.history && state.history.length > 0) {
    const items = playlistHistoryContainer.querySelectorAll<HTMLElement>('.history-item');
    state.history.forEach((track, i) => {
      const item = items[i];
      if (!item) return;
      const fillBar = item.querySelector<HTMLElement>('.preload-fill-bar');
      const isPreloaded = !!track.isPreloaded;
      const isPreloading = !!track.isPreloading;
      const fillPct = isPreloaded ? 100 : track.preloadProgress || 0;

      if (fillBar) {
        const safeScale = Math.max(0.0001, fillPct / 100);
        fillBar.style.width = '100%';
        fillBar.style.transform = `scaleX(${fillPct / 100})`;
        fillBar.style.setProperty('--progress-scale', String(safeScale));
      }
      item.classList.toggle('is-preloaded', isPreloaded);
      item.classList.toggle('is-preloading', isPreloading);
      applyRequalifyState(item, track);
    });
  }

  refreshTrackQualityMenu();
}

export function updateSpeakersUI() {
  const speakersListContainer = byId('speakers-list-container');
  const state = store.state;
  if (!speakersListContainer) return;

  if (!state.members || state.members.length === 0) {
    speakersListContainer.innerHTML = `<div class="no-speakers" data-i18n="no_speakers">${t('no_speakers') || 'Aucun membre dans le salon vocal'}</div>`;
  } else {
    const emptyMsg = speakersListContainer.querySelector<HTMLElement>('.no-speakers');
    if (emptyMsg) {
      emptyMsg.remove();
    }

    const ignoredUsers = state.ignoredVoiceUsers || [];
    const activeUserIds = new Set(state.members.map((m) => m.id));

    Array.from(speakersListContainer.children).forEach((child) => {
      const userId = child.getAttribute('data-user-id');
      if (userId && !activeUserIds.has(userId)) {
        child.remove();
      }
    });

    state.members.forEach((member, index) => {
      const isSpeaking = (state.speakers || []).includes(member.id);
      const isDetectionEnabled = !ignoredUsers.includes(member.id);

      let item = speakersListContainer.querySelector<HTMLElement>(`[data-user-id="${member.id}"]`);

      if (!item) {
        item = document.createElement('div');
        item.className = 'speaker-item';
        item.setAttribute('data-user-id', member.id);

        const profile = document.createElement('div');
        profile.className = 'speaker-profile';

        if (member.avatar) {
          const avatarImg = document.createElement('img');
          avatarImg.src = member.avatar;
          avatarImg.alt = member.displayName;
          avatarImg.className = 'avatar-mock';
          avatarImg.style.objectFit = 'cover';
          profile.appendChild(avatarImg);
        } else {
          const avatarDiv = document.createElement('div');
          avatarDiv.className = 'avatar-mock';
          avatarDiv.textContent = member.displayName.charAt(0).toUpperCase();
          profile.appendChild(avatarDiv);
        }

        const name = document.createElement('span');
        name.className = 'speaker-name';
        name.textContent = member.displayName;
        profile.appendChild(name);

        const controls = document.createElement('div');
        controls.className = 'speaker-controls';

        /*
         * Le micro coupé, avant l'interrupteur.
         *
         * Il explique ce que la boîte ne dirait pas autrement : un
         * membre dont le halo ne s'allume jamais n'a pas forcément la
         * détection vocale coupée — il peut simplement s'être tu. Les
         * deux se ressemblent à l'écran et n'ont rien à voir.
         *
         * La place est réservée en permanence, `visibility` plutôt que
         * `display` : sans cela, chaque personne qui coupe son micro
         * décalerait son interrupteur, et la colonne cesserait d'être
         * une colonne. Cachée, l'icône sort aussi de l'arbre
         * d'accessibilité — un lecteur d'écran n'annonce pas un micro
         * coupé qui ne l'est pas.
         */
        const mute = document.createElement('span');
        mute.className = 'speaker-mute';
        mute.innerHTML =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
          'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
          '<line x1="1" y1="1" x2="23" y2="23"></line>' +
          '<path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"></path>' +
          '<path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"></path>' +
          '<line x1="12" y1="19" x2="12" y2="23"></line>' +
          '<line x1="8" y1="23" x2="16" y2="23"></line></svg>';
        controls.appendChild(mute);

        const switchLabel = document.createElement('label');
        switchLabel.dataset.perm = 'volume.ducking';
        switchLabel.className = 'switch switch-mini';

        const switchInput = document.createElement('input');
        switchInput.type = 'checkbox';
        switchInput.addEventListener('change', (e) => {
          sendWS({
            type: 'toggleVoiceDetection',
            data: {
              userId: member.id,
              enabled: (e.target as HTMLInputElement).checked,
            },
          });
        });

        const switchSlider = document.createElement('span');
        switchSlider.className = 'switch-slider';

        switchLabel.appendChild(switchInput);
        switchLabel.appendChild(switchSlider);

        const glow = document.createElement('div');
        glow.className = 'speaking-glow';

        controls.appendChild(switchLabel);
        controls.appendChild(glow);

        item.appendChild(profile);
        item.appendChild(controls);

        speakersListContainer.appendChild(item);
      }

      item.className = `speaker-item ${isSpeaking ? 'active-speaking' : ''} ${!isDetectionEnabled ? 'voice-disabled' : ''}`;

      const nameSpan = item.querySelector<HTMLElement>('.speaker-name');
      if (nameSpan && nameSpan.textContent !== member.displayName) {
        nameSpan.textContent = member.displayName;
      }

      const switchLabel = item.querySelector<HTMLElement>('.switch-mini');
      if (switchLabel) {
        switchLabel.dataset.tooltip = isDetectionEnabled
          ? t('tooltip_voice_det_on') || 'Détection vocale activée'
          : t('tooltip_voice_det_off') || 'Détection vocale désactivée';
      }

      /*
       * Le micro coupé se relit à chaque état : c'est une chose qui change
       * en cours de route, contrairement au nom ou à l'avatar.
       *
       * S'être tu et avoir été fait taire donnent la même icône — dans les
       * deux cas plus rien ne sort — mais pas la même infobulle : l'un se
       * défait d'un clic par l'intéressé, l'autre non.
       */
      const muteBadge = item.querySelector<HTMLElement>('.speaker-mute');
      if (muteBadge) {
        const silenced = Boolean(member.selfMute) || Boolean(member.serverMute);
        muteBadge.classList.toggle('is-muted', silenced);
        muteBadge.dataset.tooltip = member.serverMute
          ? t('tooltip_mic_muted_server') || 'Micro coupé par un modérateur'
          : t('tooltip_mic_muted') || 'Micro coupé';
      }

      const switchInput = item.querySelector<HTMLInputElement>('.switch-mini input');
      if (switchInput && switchInput.checked !== isDetectionEnabled) {
        switchInput.checked = isDetectionEnabled;
      }

      if (speakersListContainer.children[index] !== item) {
        speakersListContainer.insertBefore(item, speakersListContainer.children[index]);
      }
    });
  }
}

/** Branche le module sur la page ; appelé par boot.ts, dans l'ordre de la page. */
export function start(): void {
  window.addEventListener('dragend', () => {
    clearAllDragIndicators();
  });

  window.addEventListener('drop', () => {
    clearAllDragIndicators();
  });

  // Filet de sécurité global : sans ceci, le curseur bascule sur l'icône "dépôt
  // interdit" dès qu'on survole une zone sans gestionnaire dragover dédié, ce qui
  // casse l'effet de main persistante pendant tout le drag.
  window.addEventListener('dragover', (e) => {
    if (e.defaultPrevented) return; // une zone de dépôt plus spécifique gère déjà l'évènement
    if (!store.activeDragData && !isFileDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = store.activeDragData ? 'move' : 'copy';
    }
  });
}
