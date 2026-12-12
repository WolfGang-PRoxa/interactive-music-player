window.MusicPlayer = window.MusicPlayer || {};

/**
 * preloadProgress — Reporte l'avancée des téléchargements sur le dernier état.
 *
 * Tant qu'un téléchargement ne fait qu'avancer, le bot n'envoie plus l'état
 * complet du tableau de bord (playlists comprises) à chaque palier, mais un
 * message `preloadProgress` : l'adresse de chaque piste en cours et son
 * pourcentage. Ce module l'applique aux pistes de l'état déjà reçu — piste en
 * cours, file, historique, playlists — partout où l'adresse apparaît. Un début,
 * une fin ou un échec de téléchargement arrivent toujours par un état complet.
 *
 * Une requalification (le fichier en cache est retéléchargé dans une autre
 * qualité) garde la piste « préchargée » : seule sa barre de requalification
 * avance.
 */
(function () {
  /**
   * @param {object} state - Le dernier état reçu, modifié en place
   * @param {{ url: string, progress: number, requalify: boolean }[]} downloads
   * @returns {number} Le nombre de pistes modifiées
   */
  function applyPreloadProgress(state, downloads) {
    if (!state || !Array.isArray(downloads) || downloads.length === 0) return 0;
    const byUrl = new Map();
    for (const d of downloads) if (d && d.url) byUrl.set(d.url, d);

    let changed = 0;
    const patch = (track) => {
      if (!track || !track.url) return;
      const d = byUrl.get(track.url);
      if (!d) return;
      if (d.requalify) {
        if (track.requalify && track.requalify.progress !== d.progress) {
          track.requalify.progress = d.progress;
          changed++;
        }
        return;
      }
      if (track.isPreloaded) return;
      if (!track.isPreloading || track.preloadProgress !== d.progress) {
        track.isPreloading = true;
        track.preloadProgress = d.progress;
        changed++;
      }
    };

    patch(state.currentTrack);
    (state.queue || []).forEach(patch);
    (state.history || []).forEach(patch);
    (state.playlists || []).forEach((p) => (p.tracks || []).forEach(patch));
    return changed;
  }

  window.MusicPlayer.applyPreloadProgress = applyPreloadProgress;
})();
