# 10 — Versiones

[← Índice](README.md)

Una instalación lleva una sola versión del bot: la que entregó la aplicación de
escritorio. Ya no hay catálogo de releases ni cambio de versión desde el panel;
la aplicación se actualiza en bloque, ventana, bot y dependencias juntos, desde
las releases de GitHub.

---

## Una aplicación, una versión

El código del bot y sus `node_modules` se entregan en la carpeta del programa,
bajo `resources/bot/`, y se sustituyen en cada actualización. Nada se copia en
otro sitio: los datos viven aparte y nunca se tocan.

[`src/utils/version.ts`](../../../src/utils/version.ts) lee la versión en el
`package.json` entregado con el código. La aplicación pone `IMP_PACKAGED=1` en
el entorno del bot: se muestra entonces por su número, `v0.1.0` por ejemplo.
Sin ella, es código en curso de escritura, mostrado como `DEV (0.1.0)`.

## Las actualizaciones

La aplicación ([`desktop/`](../../../desktop/)) se apoya en electron-updater,
como las demás aplicaciones de escritorio del mismo autor. Sus ajustes aparecen
en los Ajustes Generales, bajo la versión, solo en la ventana de la aplicación;
desde un navegador solo se ve la versión.

| Ajuste | Predeterminado |
|---|---|
| Comprobar al arrancar y luego a intervalos regulares | Activado, cada hora |
| Descargar automáticamente, en segundo plano | Activado |
| Instalar al cerrar la aplicación | Activado |
| Mostrar las novedades tras una actualización | Activado |
| «Buscar ahora» y «Reiniciar para instalar» | Siempre disponibles |

Antes de instalar, el bot se apaga con suavidad: un fundido, y luego se guarda
el estado de reproducción, que se recupera en el siguiente arranque.

## Dónde viven los datos

| Qué | Dónde |
|---|---|
| `.env`, ajustes, listas, sesiones, registros | `%APPDATA%\Interactive Music Player\` |
| Importaciones, caché de precarga, descargas | `%LOCALAPPDATA%\Interactive Music Player\` |
| Ajustes de la aplicación | `%APPDATA%\Interactive Music Player\desktop.json` |
| Programa | `%LOCALAPPDATA%\Programs\interactive-music-player\` |

El bot se lanza con la primera carpeta como directorio de trabajo: todo lo que
se resuelve desde `process.cwd()` encuentra allí `.env` y `data/`. La segunda se
le indica con `IMP_HEAVY_DIR`, leída por
[`src/utils/dataDirs.ts`](../../../src/utils/dataDirs.ts). En el primer
arranque, la 0.1.0 recupera los datos de la 0.0.7, guardados en
`%LOCALAPPDATA%\com.wolfgangproxa.interactive-music-player\bot\`.

## En desarrollo

Lanzado desde el código (`npm start`, o `npm run dev` en `desktop/`), el bot
conserva `.env` y `data/` en la raíz del repositorio, y el panel de control
muestra «DEV». Es la única versión de desarrollo: lo que se distribuye es siempre
la aplicación instalada, que solo lanza el bot que trae consigo.

## En caso de modificación

- Resolver una ruta de datos desde `process.cwd()` o `dataDirs`, nunca desde
  `__dirname`: sería la carpeta del programa, sustituida en cada actualización.
- Un dato pesado (medio, caché) pasa por `dataDirs.heavyDir()`, para acabar en
  `%LOCALAPPDATA%` y no en el perfil itinerante.
