# 08 — Registro

[← Índice](README.md)

---

## Uso

```js
const log = require('../utils/logger');   // ruta relativa al archivo

log.debug('[Ducking Debug] Détection parole - Début');
log.info('[Player] ▶ En lecture : ' + track.title);
log.success('[Bot] Connecté à Discord');
log.warn('[Upload] Extension refusée : ' + name);
log.error('[Player] Erreur de lecture :', err);   // un Error conserva su pila
```

**`console.*` ya no debe usarse en `src/`** (salvo en `web/public/`, que se
ejecuta en el navegador). El logger es el único punto de entrada.

---

## Niveles

| Nivel | Gravedad | Uso |
|---|---|---|
| `debug` | 10 | Trazas internas, detalle de diagnóstico |
| `info` | 20 | Desarrollo normal |
| `success` | 20 | Etapa lograda notable — variante de `info`, distinguida en la visualización |
| `warn` | 30 | Anomalía no bloqueante |
| `error` | 40 | Fallo |

`LOG_LEVEL` fija el umbral (por defecto `debug`, luego pasa todo). `success`
comparte la gravedad de `info`: filtrar a `info` conserva ambos.

Las salidas de gravedad `warn` y superior van a `stderr`, las demás a `stdout`.

---

## Lo que este módulo ha sustituido

Antes, [`WebServer.js`](../../../src/web/WebServer.js) **sustituía
`console.log`, `console.warn`, `console.error` y `console.info`** al cargarse el
módulo, para captar los mensajes y enviarlos al panel de control. De ello se
derivaban dos defectos.

**Un acoplamiento invertido.** El módulo web gobernaba el registro de toda la
aplicación. Cargar `WebServer` tenía como efecto secundario modificar `console`
globalmente.

**Un nivel adivinado a partir del texto.** El nivel se deducía por búsqueda de
subcadenas:

```js
else if (u.includes('WARN') || u.includes('WARNING') || u.includes('ATTENTION'))
    detectedLevel = 'WARN';
```

Un mensaje francés perfectamente normal que contuviera «attention» se clasificaba
así como advertencia. La misma heurística existía **por duplicado** del lado del
cliente, en `logs.js`, donde reescribía el nivel de toda entrada `INFO`.

El nivel se fija ahora en el punto de llamada, y ambas heurísticas se han
retirado.

---

## Arquitectura

El logger es **autónomo**: no tiene ninguna dependencia hacia el servidor web. El
acoplamiento está invertido — `WebServer` se suscribe a él.

```
   módulos de la aplicación
          │  log.info(...)
          ▼
   ┌──────────────┐
   │   Logger     │
   └──────┬───────┘
          ├──► process.stdout / stderr        (terminal)
          ├──► historial en memoria (200)      (clientes nuevos)
          ├──► suscriptores                    (WebServer → WebSocket)
          └──► búfer → logs/interactive-music-player.log (agrupado, en rotación)
```

### Suscripción

```js
log.subscribe((entry) => { /* entry = { timestamp, level, text } */ });
```

Devuelve una función para darse de baja. `WebServer` la utiliza en su constructor
para difundir cada entrada a los clientes WebSocket conectados.

`log.getHistory()` devuelve las 200 últimas entradas, enviadas al conectarse un
cliente bajo el tipo `logsHistory`.

### Formateo de los argumentos

| Tipo | Representación |
|---|---|
| `string` | tal cual |
| `Error` | `err.stack`, mensaje y pila conservados |
| objeto | `util.inspect(obj, { depth: 2, breakLength: Infinity })`, en una línea |
| otro | `String(arg)` |

El tratamiento de los `Error` es una corrección notable: el formateo antiguo
utilizaba `JSON.stringify`, que reduce un `Error` a `{}`. El panel de control no
mostraba, por tanto, nada aprovechable para diagnosticar una avería.

### Escritura en disco

Un solo archivo, en rotación, según el estándar «Errores y registros» de las
aplicaciones del autor ([`logCore.js`](../../../src/utils/logCore.js)):

- `interactive-music-player.log`, luego `.1.log` y `.2.log`: alrededor de 1 MB
  cada uno, tres archivos como máximo; más allá, el más antiguo desaparece;
- en la carpeta de datos: `%APPDATA%\Interactive Music Player\logs` para la
  aplicación de escritorio, `data/logs` para un clon del repositorio.

El bot y la aplicación de escritorio escriben **en el mismo archivo**: el tamaño
se vuelve a leer antes de cada escritura, para que la rotación hecha por uno la
vea el otro. La aplicación añade sus propias líneas (`[app]`, `[window]`) y lo
que el proceso del bot escribe en su salida (`[node]`): un módulo que falta, un
error de sintaxis, todo lo que ocurre antes de abrir el registro. Bajo la
aplicación, el bot ya no copia nada en su salida estándar, que nadie lee.

Las líneas se **agrupan**: escritura tras 250 ms o 64 entradas. `flush()` fuerza
la escritura y está conectado a `process.on('exit')`.

Formato de línea — fecha, nivel, versión, parte de la aplicación, mensaje; el
resto de un mensaje de varias líneas se sangra cuatro espacios:

```
2026-12-11 15:02:11 ERROR v0.2.0 [bot] [WebServer] Play error: Error: …
    at …
```

### Secretos

Nada que dé acceso llega al disco ni al terminal del panel: los valores de las
variables cuyo nombre contiene `TOKEN`, `SECRET`, `PASSWORD` o `KEY`, el token
del panel y las formas conocidas (token de Discord, tokens de GitHub, JWT, token
de túnel de Cloudflare, cabeceras `Authorization`, parámetros `?token=`). La
carpeta personal pasa a ser `%USERPROFILE%`.

Los registros de las versiones 0.1.0 y anteriores (un archivo por arranque,
`latest.log`, `desktop-process.log`) se eliminan en el primer arranque.

---

## Configuración

`log.configure()` se llama una vez, al cargar
[`WebServer.js`](../../../src/web/WebServer.js):

```js
log.configure({
  dir: (process.env.IMP_LOG_DIR || '').trim() || path.join(process.cwd(), 'data', 'logs'),
  level: process.env.LOG_LEVEL || 'debug',
  version: currentVersion().packageVersion || '?',
  echo: process.env.IMP_SUPERVISOR !== 'desktop',
});
```

La aplicación de escritorio define `IMP_LOG_DIR`. Sin llamada a `configure()`,
el logger solo escribe en la salida estándar. Es el caso de
[`deploy-commands.js`](../../../src/deploy-commands.js), que no carga el
servidor web.

---

## Lo que ve el usuario

El servidor avisa al panel con `webServer._sendError(notice, error)`: `notice`
lleva una clave de traducción (`locales/*.json`), su texto de reserva y sus
valores. El usuario lee un mensaje en su idioma que dice qué ha pasado y qué
hacer — nunca una traza técnica.

Ante un **fallo real**, quien llama pasa también el error (que ya ha
registrado): el botón de copiar de la notificación pasa a ser «Copiar los
detalles» (hora, versión, mensaje, error técnico sin secretos; para un invitado,
solo su primera línea, sin rutas), y la notificación ofrece «Abrir el registro»
en la ventana de la aplicación, «Informar de un problema» en otros lugares. Ver
[`js/problems.js`](../../../src/web/public/js/problems.js).

«Informar de un problema», en los ajustes y en las pantallas de fallo de la
aplicación, abre la página «New issue» del repositorio rellenada con la versión,
el sistema y — solo para el propietario — las 40 últimas líneas del registro
([`report.js`](../../../src/web/report.js), ruta `/api/report`).

Los errores imprevistos se capturan todos: los del bot
([`index.js`](../../../src/index.js), que los escribe y luego se detiene), los
del proceso principal de la aplicación y de sus ventanas
([`journal.ts`](../../../desktop/src/main/journal.ts)), los del navegador
(`clientErrors.js`).

---

## Registros del lado del cliente

El panel de control puede devolver sus propios mensajes al servidor mediante el
mensaje WebSocket `clientLog`:

```js
window.MusicPlayer.sendWS({ type: 'clientLog', data: { source: 'Video', message: '…' } });
```

Se registran en `info` con el prefijo suministrado, y luego se redifunden como
cualquier otra entrada.
