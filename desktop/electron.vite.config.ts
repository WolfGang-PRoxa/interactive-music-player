import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

/**
 * Trois morceaux, comme toute application electron-vite :
 *
 *  - `main` : le processus principal — superviseur du bot, zone de
 *    notification, fenêtres, mises à jour ;
 *  - `preload` : deux ponts, l'un pour la fenêtre d'état, l'autre pour la
 *    fenêtre du tableau de bord ;
 *  - `renderer` : les deux pages embarquées, la fenêtre d'état et la page
 *    d'attente. Le tableau de bord lui-même vient du serveur du bot.
 */
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          launcher: resolve(__dirname, 'src/preload/launcher.ts'),
          dashboard: resolve(__dirname, 'src/preload/dashboard.ts'),
        },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          starting: resolve(__dirname, 'src/renderer/starting.html'),
        },
      },
    },
  },
});
