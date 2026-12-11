# 08 — Logging

[← Contents](README.md)

---

## Usage

```js
const log = require('../utils/logger');   // path relative to the file

log.debug('[Ducking Debug] Détection parole - Début');
log.info('[Player] ▶ En lecture : ' + track.title);
log.success('[Bot] Connecté à Discord');
log.warn('[Upload] Extension refusée : ' + name);
log.error('[Player] Erreur de lecture :', err);   // an Error keeps its stack
```

**`console.*` must no longer be used in `src/`** (apart from `web/public/`, which
runs in the browser). The logger is the only entry point.

---

## Levels

| Level | Severity | Use |
|---|---|---|
| `debug` | 10 | Internal traces, diagnostic detail |
| `info` | 20 | Normal course of events |
| `success` | 20 | Notable successful step — a variant of `info`, distinguished on display |
| `warn` | 30 | Non-blocking anomaly |
| `error` | 40 | Failure |

`LOG_LEVEL` sets the threshold (default `debug`, so everything gets through).
`success` shares the severity of `info`: filtering at `info` keeps both.

Output of severity `warn` and above goes to `stderr`, the rest to `stdout`.

---

## What this module replaced

Previously, [`WebServer.js`](../../../src/web/WebServer.js) **replaced
`console.log`, `console.warn`, `console.error` and `console.info`** when the
module was loaded, in order to capture messages and send them to the dashboard.
Two flaws followed from this.

**An inverted coupling.** The web module drove the logging of the whole
application. Loading `WebServer` had the side effect of modifying `console`
globally.

**A level guessed from the text.** The level was deduced by substring search:

```js
else if (u.includes('WARN') || u.includes('WARNING') || u.includes('ATTENTION'))
    detectedLevel = 'WARN';
```

A perfectly ordinary French message containing "attention" was therefore
classified as a warning. The same heuristic existed **twice over** on the client
side, in `logs.js`, where it rewrote the level of every `INFO` entry.

The level is now fixed at the call site, and both heuristics have been removed.

---

## Architecture

The logger is **self-contained**: it has no dependency on the web server. The
coupling is inverted — `WebServer` subscribes to it.

```
   application modules
          │  log.info(...)
          ▼
   ┌──────────────┐
   │   Logger     │
   └──────┬───────┘
          ├──► process.stdout / stderr        (terminal)
          ├──► in-memory history (200)         (new clients)
          ├──► subscribers                     (WebServer → WebSocket)
          └──► buffer → logs/interactive-music-player.log (batched, rotated)
```

### Subscription

```js
log.subscribe((entry) => { /* entry = { timestamp, level, text } */ });
```

Returns an unsubscribe function. `WebServer` uses it in its constructor to
broadcast every entry to the connected WebSocket clients.

`log.getHistory()` returns the last 200 entries, sent when a client connects
under the `logsHistory` type.

### Formatting of the arguments

| Type | Rendering |
|---|---|
| `string` | as-is |
| `Error` | `err.stack`, message and stack preserved |
| object | `util.inspect(obj, { depth: 2, breakLength: Infinity })`, on one line |
| other | `String(arg)` |

The handling of `Error` values is a notable correction: the old formatting used
`JSON.stringify`, which reduces an `Error` to `{}`. The dashboard therefore
displayed nothing usable for diagnosing a breakdown.

### Writing to disk

A single file, rotated, following the "Errors and logs" standard of the
author's apps ([`logCore.js`](../../../src/utils/logCore.js)):

- `interactive-music-player.log`, then `.1.log` and `.2.log`: about 1 MB each,
  three files at most; beyond that, the oldest goes;
- in the data folder: `%APPDATA%\Interactive Music Player\logs` for the
  desktop app, `data/logs` for a clone of the repository.

The bot and the desktop app write **to the same file**: the size is read again
before each write, so that a rotation made by one is seen by the other. The app
adds its own lines (`[app]`, `[window]`) and what the bot's process writes on
its output (`[node]`): a missing module, a syntax error, anything that happens
before the log is open. Under the app, the bot no longer echoes to its standard
output, which nobody reads.

Lines are **batched**: written after 250 ms or 64 entries. `flush()` forces
the write and is hooked to `process.on('exit')`.

Line format — date, level, version, part of the app, message; the rest of a
multi-line message is indented by four spaces:

```
2026-12-11 15:02:11 ERROR v0.2.0 [bot] [WebServer] Play error: Error: …
    at …
```

### Secrets

Nothing that grants access reaches the disk or the dashboard's terminal: the
values of variables whose name contains `TOKEN`, `SECRET`, `PASSWORD` or `KEY`,
the dashboard token, and the known shapes (Discord token, GitHub tokens, JWT,
Cloudflare tunnel token, `Authorization` headers, `?token=` parameters). The
home folder becomes `%USERPROFILE%`.

The logs of versions 0.1.0 and earlier (one file per start, `latest.log`,
`desktop-process.log`) are deleted on first launch.

---

## Configuration

`log.configure()` is called once, when
[`WebServer.js`](../../../src/web/WebServer.js) loads:

```js
log.configure({
  dir: (process.env.IMP_LOG_DIR || '').trim() || path.join(process.cwd(), 'data', 'logs'),
  level: process.env.LOG_LEVEL || 'debug',
  version: currentVersion().packageVersion || '?',
  echo: process.env.IMP_SUPERVISOR !== 'desktop',
});
```

`IMP_LOG_DIR` is set by the desktop app. Without a call to `configure()`, the
logger only writes to the standard output. That is the case for
[`deploy-commands.js`](../../../src/deploy-commands.js), which does not load the
web server.

---

## What the user sees

The server notifies the dashboard with `webServer._sendError(notice, error)`:
`notice` carries a translation key (`locales/*.json`), its fallback text and
its values. The user reads a message in their language that says what happened
and what to do — never a technical trace.

For a **real failure**, the caller also passes the error (which it has logged):
the notification's copy button becomes "Copy details" (time, version, message,
technical error without secrets; only its first line, without paths, for a
guest), and the notification offers "Open the log" in the app's window,
"Report a problem" elsewhere. See
[`js/problems.js`](../../../src/web/public/js/problems.js).

"Report a problem", in the settings and on the app's failure screens, opens the
repository's "New issue" page filled with the version, the system and — for the
owner only — the last 40 lines of the log
([`report.js`](../../../src/web/report.js), route `/api/report`).

Unexpected errors are all caught: the bot's
([`index.js`](../../../src/index.js), which writes them and then stops), those
of the app's main process and windows
([`journal.ts`](../../../desktop/src/main/journal.ts)), the browser's
(`clientErrors.js`).

---

## Client-side logs

The dashboard can send its own messages back to the server through the
`clientLog` WebSocket message:

```js
window.MusicPlayer.sendWS({ type: 'clientLog', data: { source: 'Video', message: '…' } });
```

They are logged at `info` level with the prefix supplied, then rebroadcast like
any other entry.
