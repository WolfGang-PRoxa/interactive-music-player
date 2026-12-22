# 01 — Arquitectura

[← Índice](README.md)

---

## Árbol de directorios

```
src/
├── index.ts                  Punto de entrada: cliente Discord, player, ducking, parada
├── config.ts                 Constantes y valores predeterminados (no modificados en ejecución)
├── deploy-commands.ts        Script de registro de los comandos de barra
│
├── audio/
│   ├── PlaybackSession.ts    Estado de reproducción por servidor (esquema declarado)
│   ├── DuckingManager.ts     Detección de voz → gobierno del volumen
│   ├── VolumeController.ts   Fundidos progresivos sobre el nodo de audio
│   ├── PlayerEvents.ts       Escuchadores de eventos de discord-player
│   ├── PresenceManager.ts    Llegada y salida del bot según la ocupación del canal
│   ├── PreloadManager.ts     Caché en disco de las pistas remotas
│   ├── rangeStream.ts        Descarga por tramos, para sortear la limitación
│   ├── LocalFilePlayer.ts    Utilidades de escaneo de carpetas de audio
│   ├── LoudnessAnalyzer.ts   Medición LUFS de un archivo, mediante FFmpeg
│   ├── loudness.ts           Medición + objetivo → ganancia, sin saber nada de audio
│   ├── channelQueue.ts       La cola, ordenada canal de voz por canal de voz
│   ├── transitions.ts        Desvíos colocados entre dos títulos de una lista
│   ├── videoSource.ts        Resolución del flujo de imagen de una pista
│   ├── playbackSettings.ts   Velocidad y efectos de mezcla, sea cual sea la vía de audio
│   └── mix/                  Bus de mezcla: la difusión común, dos pistas superponibles
│       ├── format.ts         Formato de intercambio PCM y troceado en tramas
│       ├── input.ts          Resolución de una pista en entrada FFmpeg
│       ├── MixSource.ts      Una canción decodificada, con ganancia y filtro
│       ├── MixBus.ts         El flujo permanente enviado a Discord
│       ├── MixEngine.ts      Orquestación por servidor y gobierno de la cola
│       ├── playerBridge.ts   Encaminamiento de los métodos del reproductor hacia el bus
│       └── index.ts          Registro de los buses, uno por servidor
│
├── broadcast/
│   └── BroadcastManager.ts   Modos de difusión, canales personales
│
├── commands/                 Comandos de barra de Discord (uno por archivo)
│
├── database/
│   ├── Database.ts           Ajustes por servidor + listas de reproducción globales
│   └── PlaybackStateManager.ts  Instantánea y restauración de la reproducción
│
├── utils/
│   ├── logger.ts             Registro de la aplicación
│   ├── atomicJson.ts         Lectura/escritura JSON resistentes a los fallos
│   ├── mediaPaths.ts         Salvaguarda de las rutas servidas al cliente
│   ├── downloadDir.ts        Carpeta donde se escriben los archivos descargados
│   ├── downloadFormats.ts    Contenedores ofrecidos → argumentos de FFmpeg
│   ├── mp3.ts                Análisis de un MP3 parcial, para reanudar una precarga
│   ├── artwork.ts            Carátula de reserva, servida por el bot y no por un tercero
│   ├── setAsideQueue.ts      Cola apartada por una lista de reproducción
│   ├── historyOrder.ts       Reinserción de un historial en una cola LIFO
│   ├── paths.ts              Comparación y limpieza de rutas
│   ├── duration.ts           Formateo y análisis de las duraciones
│   ├── version.ts            Versión en curso, leída de package.json
│   ├── dataDirs.ts           Carpetas de los datos ligeros y pesados
│   ├── embeds.ts             Recuadros de Discord
│   └── permissions.ts        Verificaciones de permisos de Discord
│
├── types/                  Tipos compartidos entre módulos
│
└── web/
    ├── WebServer.ts          Servidor HTTP + WebSocket, agregación del estado
    ├── auth.ts               Testigo de acceso (HTTP y WebSocket)
    ├── oauth.ts              Recorrido OAuth2 de Discord
    ├── sessions.ts           Sesiones de pestaña, de corta duración
    ├── owner.ts              Cuenta propietaria de la instalación
    ├── guests.ts             Libro de los invitados ya venidos
    ├── permissions.ts        Lo que un invitado tiene derecho a hacer
    ├── cloudflare.ts         Publicación del panel en internet
    ├── oauthRelay.ts         Relé de retorno OAuth del uso compartido rápido
    ├── uploadService.ts      Recepción e integración de los archivos importados
    ├── chunkedUpload.ts      Archivos enviados en trozos, recompuestos
    ├── routes/api.ts         Rutas HTTP (stream, download, upload, video-info)
    ├── routes/auth.ts        Recorrido de autenticación de un invitado
    ├── websocket/
    │   ├── wsHandler.ts      Enrutador de los mensajes WebSocket
    │   ├── handlerUtils.ts   Ayudantes compartidos por los handlers
    │   └── handlers/         Un módulo por dominio + tabla de enrutamiento
    ├── client/                Panel, en TypeScript
    └── public/               Página, estilos, idiomas e imágenes
```

La carpeta `data/`, creada en ejecución, no está versionada:

```
data/
├── settings.json           Ajustes por servidor + listas de reproducción globales
├── playback_state.json     Último estado de reproducción conocido
├── dashboard-token         Testigo de acceso generado en el primer arranque
├── owner.json              Cuenta propietaria de la instalación
├── guests.json             Libro de los invitados ya venidos
├── sessions.json           Sesiones de Discord abiertas
├── uploads/                Archivos importados, nombrados por huella
├── cache/                  Pistas remotas precargadas en MP3
├── downloads/              Archivos descargados, si no se elige otra carpeta
└── logs/                   interactive-music-player.log, en rotación (3 × 1 MB)
```

La aplicación de escritorio guarda estos datos en otro sitio: `.env` y `data/`
en `%APPDATA%\Interactive Music Player`, `uploads/`, `cache/` y `downloads/` en
`%LOCALAPPDATA%\Interactive Music Player` (o en la carpeta de archivos elegida
en sus ajustes), el registro en `%APPDATA%\Interactive Music Player\logs`. Véase
[10 — Versiones](10-versions.md).

La carpeta `tools/` no alberga nada que el bot cargue: `keep-voice-receiver.js`,
enganchado a la instalación de las dependencias (véase [03](03-ducking.md)), y
`oauth-relay/`, el relé de conexión de Discord (véase
[11](11-acces-distant.md)).

**Quién lanza el bot.** La aplicación de escritorio, y solo ella: comprueba la
configuración, elige el Node, vigila el proceso y lo detiene. Su funcionamiento
se describe en [`desktop/README.md`](../../../desktop/README.md). Considera que el
bot está listo en cuanto responde el puerto del panel de control, que el bot abre
antes de conectarse a Discord (`webServer.listen` en `src/index.ts`), y se une a
un bot ya en marcha en lugar de lanzar un segundo.

`GET /api/clients` le da el número de paneles conectados y la dirección en la que
abrir el suyo, la de `oauth.publicUrl()`, donde vive la sesión de Discord. El
reinicio y el apagado toman el canal del panel de control, un WebSocket
autenticado (`src/web/websocket/handlers/systemHandlers.ts`): exponerlos una
segunda vez, por HTTP, habría ampliado la superficie de ataque sin aportar nada.

En desarrollo, `npm start` lanza el bot solo, en un terminal.

---

## Secuencia de arranque

`npm start` ejecuta [`src/index.ts`](../../../src/index.ts), en este orden:

**1. Corrección de Windows.** Antes de todo `require`, `child_process.spawn` se
envuelve para forzar `windowsHide: true`. Sin ello, cada llamada a FFmpeg o
yt-dlp hace aparecer una ventana de consola. La corrección debe preceder a las
demás importaciones para cubrir las bibliotecas de terceros.

**2. Registro de los filtros de velocidad.** Se declaran 286 filtros FFmpeg
`speed_x_xx` (véase
[02 — Reproducción de audio](02-lecture-audio.md#velocidad-de-reproducción)).

**3. Validación del entorno.** La ausencia de `DISCORD_TOKEN` interrumpe el
arranque.

**4. Creación del cliente Discord** con las intenciones `Guilds`,
`GuildVoiceStates` y `GuildMessages`.

**5. Apertura del servidor web** (`webServer.listen`), y luego carga de los
comandos desde `src/commands/`. El panel se sirve desde aquí, en estado
_arranque_: hasta `ClientReady`, los mensajes WebSocket y las rutas HTTP que
necesitan Discord, una cola o el reproductor quedan apartados, y la página
muestra un aviso (ver [05](05-tableau-de-bord.md)). La aplicación de escritorio
abre así su ventana en uno o dos segundos.

**6. Inicialización de discord-player**, registro de los extractores, de los
escuchadores de eventos y del gestor de precarga.

**7. Conexión a Discord.** En el evento `ClientReady`:
- anuncio de la versión en curso;
- elección del canal de apertura — el favorito al encender, el último visitado
  al reanudar (véase [06](06-persistance.md#database));
- el servidor web recibe el cliente, levanta la barrera del arranque y atiende
  los paneles abiertos entretanto (`webServer.start`);
- restauración del estado de reproducción guardado, con la precarga suspendida
  hasta el final;
- programación del guardado periódico (cada 5 s) y de la red de seguridad de la
  regla de presencia (cada 30 s).

```
index.js
  ├─ patch spawn (win32)
  ├─ dieLoudly : uncaughtException, unhandledRejection
  ├─ AudioFilters : speed_0_20 … speed_3_05, muffled
  ├─ installBridge()            (nodo de discord-player → bus de mezcla)
  ├─ new Client(...)
  ├─ webServer.listen(PORT, HOST)   (panel servido, «arranque»)
  ├─ loadCommands()
  ├─ initPlayer()
  │    ├─ extractors.register(Youtubei, Spotify, SoundCloud, AppleMusic, Attachment)
  │    ├─ registerPlayerEvents()
  │    └─ preloadManager.init()
  └─ client.login()
       └─ ClientReady
            ├─ versionLabel()
            ├─ database.applyStartupChannel({ resuming })
            ├─ webServer.start(client, PORT, HOST)   (barrera levantada)
            ├─ playbackStateManager.restoreAll()
            │    └─ finally : preloadManager.setSuspended(false)
            ├─ presenceManager.evaluate(guildId)   (para cada servidor)
            ├─ setInterval(saveState, 5000)
            └─ setInterval(presence.evaluate, 30000)
```

La precarga permanece suspendida durante toda la restauración: purga de la caché
toda pista ausente de las colas, y estas solo están completas una vez terminado
`restoreAll()`. El bucle de presencia que sigue recupera a quienes entraron en un
canal mientras tanto — ningún evento de voz los señalará después.

---

## Mapa de dependencias

Las flechas van del consumidor hacia el proveedor.

```
                    index.js
                       │
        ┌──────────────┼──────────────┬───────────────┐
        ▼              ▼              ▼               ▼
   commands/      audio/         web/WebServer   database/
        │              │              │               │
        └──────────────┴──────┬───────┴───────────────┘
                              ▼
                          utils/
              (logger, atomicJson, paths, duration, mediaPaths)
```

`utils/` no depende de nada más que de `config.ts`. Es la capa hoja: todo puede
importarla sin riesgo de ciclo.

**Existen dos ciclos**, resueltos mediante `require()` diferidos en el interior
de las funciones:

- `DuckingManager` → `WebServer` (para redifundir el estado al detectar voz);
- `PlayerEvents` → `WebServer` → `wsHandler` → handlers → `PlaybackStateManager`.

Estos `require()` en línea son deliberados. Desplazarlos a la cabecera del
archivo provocaría importaciones circulares sin resolver.

`src/index.ts` carga también sus módulos mediante `require()`, por otra razón:
su orden importa (ventanas ocultas en Windows, luego `.env`, luego `file-type`,
luego los accesores de `GuildQueue`), y unos `import` subirían todos a la
cabecera del archivo. Estos `require()` están tipados
(`require('./x') as typeof import('./x')`).

---

## Ciclo de vida de una reproducción

Ejemplo: un usuario lanza una pista desde el panel de control.

```
Navegador ───WS {type:'play', data:{query}}──► wsHandler
                                                  │
                                     handlers/playbackHandlers.handlePlay
                                                  │
                              ┌───────────────────┼────────────────────┐
                              ▼                   ▼                    ▼
                    searchLocalAwareTrack   queue.connect()      queue.play()
                    (extractores)           (canal de voz)             │
                                                                      ▼
                                                          discord-player → FFmpeg
                                                                      │
                                                           evento 'playerStart'
                                                                      │
                              ┌───────────────────────────────────────┤
                              ▼                                       ▼
                     client.setupDucking()                  webServer.broadcastState()
                     (VolumeController + DuckingManager)              │
                                                                      ▼
                                                           Navegador ◄──WS {type:'state'}
```

---

## PlaybackSession

discord-player expone un objeto `GuildQueue` por servidor. El proyecto le
adjuntaba directamente sus propias propiedades, sin encapsulación:

| Propiedad | Función |
|---|---|
| `virtualCurrentTrack`, `virtualTracks`, `virtualHistory` | Reproductor virtual del modo personal |
| `virtualIsPlaying`, `virtualIsPaused`, `virtualProgressMs`, `virtualLastUpdated` | Estado del reproductor virtual |
| `channelStates` | Instantánea de reproducción por canal de voz |
| `activeChannelId` | Canal considerado activo |
| `silencePlayer`, `silenceStream` | Emisor de silencio del modo personal |
| `transitioningToEveryone`, `transitionTrack`, `transitionTargetProgress` | Cambio personal → común |
| `isPendingTransition`, `transitionTimeout` | Cerrojo antidoble salto |
| `restorePaused`, `restoreProgress`, `restoreShouldBePaused` | Restauración en el arranque |
| `isMixFadingOut`, `mixAppliedTrackId`, `trackStartedAt` | Encadenamiento tipo DJ |
| `absentEmptyChannel`, `frozenPositionMs`, `frozenIsPlaying` | Reproducción congelada mientras el bot está fuera de un canal vacío |
| `pauseOnNextTrack` | Pausa diferida |

**Por qué era un problema.** Ninguna de estas propiedades estaba declarada en
ningún sitio: su existencia se descubría leyendo los lugares de acceso. Cada
lectura debía protegerse
(`if (!queue.virtualTracks) queue.virtualTracks = []` — 18 apariciones). Una
subida de versión de discord-player que introdujera un nombre idéntico habría
roto el bot en silencio.

### El estado pertenece ahora al proyecto

[`PlaybackSession`](../../../src/audio/PlaybackSession.ts) declara las 26
propiedades en un `SCHEMA` único, con su tipo y su valor inicial. El estado vive
en ese objeto; la cola ya no es su propietaria.

```
   queue.virtualTracks
          │  accesor instalado en GuildQueue.prototype
          ▼
   session.virtualTracks        ← PlaybackSession, propiedad del proyecto
```

**Asociación mediante `WeakMap`.** La sesión está ligada al objeto cola, no al
`guildId`: una nueva cola parte de un estado nuevo — comportamiento idéntico al
anterior — y el estado se libera con ella, sin fuga de memoria.

**Accesores en el prototipo.** Cubren todas las colas, sea cual sea la vía que
las haya creado, incluidas las que discord-player instancia por su cuenta —
fuera del alcance de una interceptación de `queues.create()`. Las propiedades
son **no enumerables**: ya no aparecen en una serialización accidental de la
cola.

### Interfaz unificada

La sesión expone accesores que enmascaran la distinción entre modo común y modo
personal:

| Método | Sustituye a |
|---|---|
| `getCurrentTrack()` | `isPersonal ? queue.virtualCurrentTrack : queue.currentTrack` |
| `getTracks()` | `isPersonal ? queue.virtualTracks : queue.tracks.toArray()` |
| `getHistory()` | `isPersonal ? queue.virtualHistory : queue.history.tracks.toArray()` |
| `getIsPlaying()` / `getIsPaused()` | derivación modo + transición |

Utilizada por `PreloadManager.getActivePreloadTracks` y
`WebServer.getPlaybackPosition`.

`isFrozen()` se suma a ese desvío. Cuando el bot se ha retirado de un canal
vaciado de sus humanos, la cola sigue viva en memoria pero el nodo de
discord-player ha desaparecido con la conexión de voz: la posición ya no viene
de él sino de `frozenPositionMs`. La congelación exige ambas cosas — la bandera
levantada **y** la ausencia de conexión —, pues la bandera puede seguir
levantada cuando el bot ya ha vuelto, y responder «congelada» fijaría entonces
el panel en una posición anterior a su regreso mientras el sonido avanza.

### Migración pendiente

Los 375 lugares de acceso existentes siguen funcionando mediante los accesores:
la sintaxis `queue.virtualTracks` no ha cambiado, solo se ha movido el
almacenamiento. Su reescritura en `session.virtualTracks`, y luego la retirada
de los accesores, puede hacerse archivo por archivo — lo esencial del beneficio
(esquema declarado, valores iniciales garantizados, protección contra las
colisiones) ya está conseguido.

---

## Puntos de atención para las modificaciones

**Añadir un comando de Discord** — crear un archivo en `src/commands/` que
exporte `{ data, execute }`, y luego relanzar `npm run deploy`. El cargador de
[`index.ts`](../../../src/index.ts) contiene un caso particular escrito a mano
para `queue.ts`, que exporta cinco comandos.

**Añadir un mensaje WebSocket** — véase
[05 — Panel de control](05-tableau-de-bord.md#añadir-un-mensaje).

**Añadir un ajuste persistente** — añadirlo a `_defaults()` en
[`Database.ts`](../../../src/database/Database.ts); los servidores ya
registrados heredan automáticamente el valor predeterminado en la lectura.
