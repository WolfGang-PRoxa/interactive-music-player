# 05 — Dashboard

[← Contents](README.md)

The dashboard is a web application served by the bot itself. It drives playback
in real time and duplicates every one of the Discord commands.

---

## Server

[`WebServer.ts`](../../../src/web/WebServer.ts) is a singleton that assembles:

- an Express **HTTP** server: static files and `/api/*` routes;
- a **WebSocket** server (`ws`) sharing the same port;
- the aggregation of the complete state (`getState`) and its broadcast.

It listens on `HOST:PORT`, **`127.0.0.1:3000` by default**. At startup, the
browser is opened automatically after 5 seconds if no client is connected, on a
URL containing the access token.

### Division of responsibilities

| File | Role |
|---|---|
| [`WebServer.ts`](../../../src/web/WebServer.ts) | Life cycle, state aggregation, broadcast |
| [`auth.ts`](../../../src/web/auth.ts) | HTTP and WebSocket access token |
| [`oauth.ts`](../../../src/web/oauth.ts), [`sessions.ts`](../../../src/web/sessions.ts) | Discord OAuth journey, per-tab sessions |
| [`owner.ts`](../../../src/web/owner.ts), [`guests.ts`](../../../src/web/guests.ts) | Owner of the installation, book of guests |
| [`permissions.ts`](../../../src/web/permissions.ts) | What a guest is allowed to do |
| [`cloudflare.ts`](../../../src/web/cloudflare.ts), [`oauthRelay.ts`](../../../src/web/oauthRelay.ts) | Publishing the dashboard on the internet, OAuth return relay |
| [`routes/api.ts`](../../../src/web/routes/api.ts) | HTTP routes |
| [`routes/auth.ts`](../../../src/web/routes/auth.ts) | A guest's authentication journey |
| [`uploadService.ts`](../../../src/web/uploadService.ts), [`chunkedUpload.ts`](../../../src/web/chunkedUpload.ts) | Reception and integration of imports, upload in pieces |
| [`websocket/wsHandler.ts`](../../../src/web/websocket/wsHandler.ts) | Message router |
| [`websocket/handlers/`](../../../src/web/websocket/handlers/) | Business logic, one module per domain |

---

## HTTP routes

All are protected by the token ([07 — Security](07-securite.md)).

| Route | Role |
|---|---|
| `GET /api/state` | Complete state, as a fallback if the WebSocket is unavailable |
| `GET /api/invite` | Link to invite the bot onto a new Discord server |
| `GET /api/stream` | Audio stream of a track, for the browser's player |
| `GET /api/download` | Transcoded download, 32 format/quality combinations (MP3, M4A, FLAC, WAV, OGG, OPUS, WEBM, MP4) |
| `GET /api/video-info` | Resolution of a video URL through yt-dlp, one-hour memory cache |
| `GET /api/video-stream` | Relays the video bytes, ranges honoured; the resolved address is signed for the bot and is worthless to a guest |
| `POST /api/upload` | File import, raw stream with an `X-File-Name` header |
| `GET /api/docs` | Contents of the embedded documentation, in the requested language |
| `GET /api/docs/content` | Markdown source of a document, designated by its identifier and its language |
| `GET /api/download-dir` | Current download folder, and the default it compares against |
| `POST /api/download-dir` | Choice of folder, validated before being kept; empty body returns to the default |
| `GET /api/browse-dirs` | Sub-folders of a path on the host machine, for the picker |
| `GET /api/version` | Running version — `dev` or the published version's tag |
| `GET /api/clients` | Number of connected dashboards, and address at which to open the dashboard; consulted by the desktop app |

`/api/docs` inventories `docs/` on every call, from the **version currently
running** and not from the shared root: the documentation displayed is therefore
that of the code that is running. The identifiers returned form the whitelist of
the content service — that service never builds a path from the request, it
looks the identifier up in the inventory it has just established. That is what
makes a directory traversal beside the point rather than against the law.

Both routes accept a `lang` parameter, that of the dashboard: `docs/` is
arranged by language — `docs/fr/`, `docs/en/`… —, the identifiers stay the same
everywhere, and the reader never asks for anything other than the language of its
interface. The value received undergoes the same treatment as the identifier: it
is compared with the folders the server has itself read, never assembled into a
path. The inventory starts from the folder of the language retained, and **never
from `docs/`**: walked from the shared root, the tree would return the language
folders themselves as so many groups, and the reader's table of contents would
turn into a language selector — whereas the language is only chosen in the
settings. A language absent from `docs/` falls back to French, as a whole.

`/api/invite` assembles the address from the application actually connected
(`client.generateInvite`, `bot` and `applications.commands` scopes): an
identifier hard-coded into the page ends up designating another application, and
Discord then answers "unknown application". It is an HTTP route and not a state
field, because `/api/state` refuses to answer as long as the bot has joined no
server — precisely the case in which this link is the only recourse.

`/api/stream` serves, in order: the preload cache file if it exists, otherwise
the local file if it is under an allowed root, otherwise an on-the-fly MP3
transcode of the remote stream.

### Range requests

The first two branches go through `serveFileWithRange()`, which answers
`206 Partial Content` with the correct `Content-Range`, bounds out-of-range ends,
handles the suffix form (`bytes=-500`), and returns `416` on an unreachable
range. An unreadable range is ignored: the whole file is served.

**This is indispensable to moving within the track.** Without a `206` response,
the browser has to download from the beginning in order to reach the requested
position. The preload cache branch announced `Accept-Ranges: bytes` while
ignoring the `Range` header: on reloading the dashboard, playback only resumed
once the download had reached the recorded position.

The remote transcode, for its part, is intrinsically sequential
(`Transfer-Encoding: chunked`) and cannot honour a range — all the more reason
for preloading to feed the cache.

### Authentication routes

Four routes escape the `/api` prefix and are carried by
[`routes/auth.ts`](../../../src/web/routes/auth.ts):

| Route | Role |
|---|---|
| `GET /auth/discord` | Departure to `discord.com`, token noted and stowed in the `state` |
| `GET /auth/discord/callback` | Return from Discord: code exchanged, session opened, back to the dashboard |
| `GET /auth/state` | Who is signed in on this tab, and what they are allowed to do |
| `POST /auth/logout` | Closes this tab's session |

The first two are **open without a token** (`PUBLIC_PATHS` in
[`auth.ts`](../../../src/web/auth.ts)): whoever clicks the link posted in the
voice channel's chat has by definition nothing to authenticate with — that is
precisely what they have come for. See
[07 — Security](07-securite.md#authentication).

---

## WebSocket protocol

### Server → client messages

| Type | Payload |
|---|---|
| `state` | Complete state (see below), emitted on events |
| `progress` | `{ progress, isPlaying, isPaused, botStats }` — emitted every second, ~200 bytes |
| `log` | One log entry `{ timestamp, level, text }` |
| `logsHistory` | The last 200 entries, on connection |
| `error` | `{ message }`, shown as a notification |
| `status` | `{ status: 'restarting' \| 'shutting_down', … }` |
| `memory` | Memory samples, as long as the side panel asks for them |
| `speakers` | Who is speaking right now, for the voice activity box |
| `permissionDenied` | A message was refused to a guest — the right that was missing |
| `shareResult`, `controlRevoked` | Aftermath of a sharing gesture, for the master and for the guest |
| `rightRequestResult`, `rightRequestAnswered`, `rightRequested` | A rights request: the answer to the guest who asks, the administrator's decision, and the ring on the administrator's side |
| `tunnelState` | State of the tunnel, when its window opens |
| `trackFormats` | Formats and bitrates actually available for a track |

### Client → server messages

56 types, declared in the routing table
[`handlers/index.ts`](../../../src/web/websocket/handlers/index.ts). Each domain
matches one module of `handlers/`:

| Domain | Messages |
|---|---|
| Playback | `play`, `pause`, `resume`, `skip`, `previous`, `stop`, `seek`, `setPlayMode`, `syncProgress`, `startPlaybackSource` |
| Queue | `removeTrack`, `playNow`, `moveOrInsertTrack`, `clearQueue`, `removeFromHistory`, `clearHistory` |
| Playlists | `createPlaylist`, `renamePlaylist`, `deletePlaylist`, `reorderPlaylists`, `addPlaylistTrack`, `addTrackToPlaylist`, `removeTrackFromPlaylist`, `movePlaylistTrack`, `setActivePlaybackSource`, `insertTransition`, `setTransitionTarget` |
| Discord server | `selectChannel`, `setDefaultChannel`, `updateSettings`, `toggleVoiceDetection`, `leaveGuild` |
| Track | `setTrackQuality`, `requestTrackFormats`, `requestTrackLoudness`, `setTrackLoudness`, `downloadTrack` |
| Control sharing | `sendInviteLink`, `admitGuest`, `shareControl`, `revokeControl`, `requestRight`, `answerRightRequest`, `muteRightRequests` |
| Tunnel | `tunnelState`, `tunnelInstall`, `tunnelMount`, `tunnelUnmount` |
| System | `requestState`, `clientLog`, `memoryStream`, `startupFadeinConsumed`, `restartBot`, `shutdownBot` |

The last four domains are **reserved for the session master**: they do not
appear in the sharing window, and a guest who sent them by hand would be refused
by [`permissions.ts`](../../../src/web/permissions.ts) (see
[07 — Security](07-securite.md#shared-rights)). Sharing, publishing the
dashboard on the internet or shutting the bot down are not playback commands.

`leaveGuild` makes the bot leave a Discord server — the wastebasket in the
settings, after confirmation of the name. The playback queue is destroyed before
the departure, then the dashboards left on that server are switched over to
another (`WebServer.reassignClients`), failing which they would no longer
receive any state. To be distinguished from the neighbouring switch, which only
hides the server in the lists of that browser — a local setting, with no effect
on the bot.

The context menu of a local track does not open its folder: a browser cannot
command the file explorer of the machine displaying it. It offers instead "Copy
the file path", which puts `track.url` on the clipboard — the user pastes that
path wherever they like. Everything is on the client side, no WebSocket message
is exchanged.

### Structure of the state

```js
{
  guildId, selectedVoiceChannelId,
  guilds: [ { id, name, voiceChannels: [ { id, name, userCount, botConnected, isPlaying } ] } ],
  currentTrack, progress: { current, currentMs, total, totalMs, percent },
  mixTransition: null | { sortante: { url, positionMs, dureeMs, ratio },
                          entrante: { url, positionMs, dureeMs, ratio, track } },
  isPlaying, isPaused, isTransitioning, repeatMode, volume,
  listenerWait: null | { playing },   // playback frozen, channel emptied of humans
  settings: { duckingEnabled, duckingLevel, duckingDelay, duckingFade,
              broadcastMode, playbackSpeed, mixEnabled, mixDuration, mixType, … },
  queue: [...], history: [...], playlists: [...],
  activePlaybackSource, playlistCurrentIndex,
  speakers: [userId], ignoredVoiceUsers: [userId],
  members: [ { id, displayName, avatar } ],
  botStats: { memory, uptime, timestamp }
}
```

Every track is enriched by `formatTrackWithPreload()` with `isPreloaded`,
`isPreloading` and `preloadProgress`.

`progress.currentMs` and `progress.totalMs` are always expressed in the file's
own time, with playback speed not applied — whatever the broadcast mode. It is
the browser that divides by `playbackSpeed` when displaying the two durations,
and it is on that scale too that repositioning requests are expected. The ratio
`currentMs / totalMs` therefore gives the progress bar directly. The position
that `queue.node.getTimestamp()` returns follows the same scale, but not its
total duration, already divided by the speed: `buildProgress()` recomputes it
from the track.

`mixTransition` is only filled in during shared broadcasting, while the mixing
bus is crossfading: two pieces then sound together, and the server's queue only
declares the second one current at the end of the overlap. The dashboard uses it
to announce the incoming title from the beginning of the fade and to animate both
lines of the playlist at once — something personal broadcasting works out on its
own from its two `<audio>` elements.

---

## Message routing

[`wsHandler.ts`](../../../src/web/websocket/wsHandler.ts) contains **no business
logic**. It assembles a context and delegates:

```js
await handler({
    ws, data, webServer, player,
    queue: player.queues.get(currentGuildId),
    currentGuildId,
    dispatch: (payload) => handleMessage(ws, payload, webServer),
});
```

`dispatch` allows a handler to reuse another — `playNow` builds on `play`. `data`
is systematically replaced by `{}` if it is absent, which relieves every handler
of having to guard against it.

### Adding a message

1. Write the function in the module of
   [`handlers/`](../../../src/web/websocket/handlers/) matching the domain, with
   the signature `(ctx)`.
2. Export it.
3. Add the line `myMessage: myModule.handleMyMessage,` in
   [`handlers/index.ts`](../../../src/web/websocket/handlers/index.ts).

The router is never modified.

---

## The refresh loop

`WebServer.start()` installs a one-second `setInterval` which, for each server:

1. advances the position of the virtual player in personal mode;
2. detects the triggering of a DJ crossfade;
3. calls `preloadManager.update()`;
4. broadcasts **only the progress** (`broadcastProgress`).

The complete state goes out on events — track changed, queue modified, setting
touched — through `broadcastState`. This separation rests on
`getPlaybackPosition()`, which computes the position without reformatting the
tracks.

### What made the one-second turn expensive

Before this separation, every tick rebroadcast the complete state: all the voice
channels, all the members, the queue, the history and **all the playlists**.
Every track went through `getTrackPreloadInfo()`, which chained about four
`fs.existsSync` calls and one `fs.statSync`.

| Tracks | Before — blocking / message | After |
|---|---|---|
| 10 | 0.3 ms / 8 KB | ~0 ms / 216 bytes |
| 50 | 1.6 ms / 40 KB | ~0 ms / 216 bytes |
| 200 | 6.5 ms / 119 KB | ~0 ms / 216 bytes |
| 500 | 16.2 ms / 277 KB | ~0 ms / 216 bytes |

The periodic payload no longer depends on the number of tracks.

### The three measures applied

1. **Progress alone on the one-second turn** — `broadcastProgress` only sends
   `{ progress, isPlaying, isPaused, botStats }`.
2. **In-memory index of the preload cache** — `PreloadManager.cacheIndex`
   replaces re-reading the disk; the status of a track goes from 32.4 µs to
   1.3 µs. An `http(s)` URL now short-circuits the local file test, which could
   not have found anything anyway.
3. **No identical re-emission** — `broadcastState` compares a signature of the
   state, `botStats` excluded (its timestamp changes on every call and would make
   any comparison useless), and sends nothing if it is unchanged.

This interval is never stopped: there is no `stop()` method.

---

## Robustness

The initialisation of a client is isolated in `_initClient()`, called under
`try/catch` from `wss.on('connection')`. An exception occurring there — for
instance `getState()` on an unexpected state — used to be an uncaught exception
that **terminated the process**: a connection to the dashboard at the wrong
moment was enough to stop the bot. The offending client now receives an error
message and is then disconnected; the bot carries on.

Incoming messages are protected in the same way: `ws.on('message')` wraps the
call to the router.

Higher up, `uncaughtException` and `unhandledRejection` are wired to
`dieLoudly()` in [`index.ts`](../../../src/index.ts). Those two handlers
**catch nothing**: they write `[FATAL]` to the log, then let the process die.
That is deliberate — carrying on after an error whose shape nobody anticipated
would leave a bot running in an unknown state, which is worse than stopping.
What they bring is the **trace**: since the bot runs without a console, what
Node writes by itself on `stderr` before dying is visible nowhere, and a token
refused at login used to depart without a word in `data/logs/`.

> `SIGTERM` is still not handled — only `SIGINT` is, with the fade-out of
> [06 — Persistence](06-persistance.md#fade-out).

A 30-second *heartbeat* (`ping`/`pong`) closes dead connections.

---

## Frontend

Around 34,000 lines of strict TypeScript, as ES modules, in
[`src/web/client/`](../../../src/web/client/). esbuild bundles them into two
files that [`index.html`](../../../src/web/public/index.html) loads from
`public/build/`: `head.js` in the header, before the first render, and `app.js`
at the bottom of the page.

Launched from the code, the bot builds them the first time the page is opened,
then on every change ([`clientBuild.ts`](../../../src/web/clientBuild.ts)):
reloading is enough. The desktop app ships them already built. The messages
exchanged with the bot have the same types on both sides
([`src/types/dashboard.ts`](../../../src/types/dashboard.ts)): a field renamed on
one side only no longer passes the type check.

| File | Role |
|---|---|
| `state.ts` | Shared state, preferences, internationalisation |
| `websocket.ts` | Connection, automatic reconnection, sending |
| `boot.ts`, `store.ts`, `controls.ts`, `dom.ts` | Start-up, shared values, access to the elements of the page |
| `app.ts` | Conductor: player, settings, personal playback |
| `player.ts`, `mediaSession.ts`, `loudnessGain.ts` | Progress bar, durations, system controls, level gain |
| `queue.ts`, `searchHistory.ts`, `downloadTarget.ts` | Queue, history, the add field and its destination |
| `playlists.ts`, `playlistTabsScroll.ts`, `transitions.ts` | Playlist tabs and switches |
| `video.ts`, `qualityMenu.ts` | Video playback, visualiser, quality and format menus |
| `logs.ts`, `clientErrors.ts` | Log terminal, reporting of browser errors |
| `drawer.ts`, `drawerWidgets.ts`, `memoryBreakdown.ts` | Statistics side panel |
| `docs.ts` | Reader for this documentation, column pagination |
| `loginGate.ts`, `account.ts`, `sharedControl.ts`, `shareTunnel.ts` | Discord sign-in, account, control sharing, tunnel |
| `versions.ts`, `githubMenu.ts` | Running version and GitHub gestures |
| `settingsModal.ts`, `speedPad.ts`, `customSelect.ts`, `outputLevel.ts`, `shortcuts.ts` | Interface controls |
| `deviceMode.ts`, `touchDrawers.ts`, `touchDragDrop.ts`, `dragPreview.ts`, `scrollLock.ts`, `scrollFade.ts` | Adaptation to touch and small screens |
| `layoutPersistence.ts` | Box layout: moving, swapping, resizing, saving |
| `tooltipSystem.ts`, `faviconAnimator.ts`, `headerButtonAnimations.ts`, `particlePath.ts`, `theme.ts`, `themeBlend.ts` | Styling, chosen theme |

The thirteen style sheets are assembled by `@import` in
[`style.css`](../../../src/web/public/style.css), the only sheet referenced by
`index.html`.

Importing a module only defines what it provides. Whatever acts on the page waits
for its `start()`, which [`boot.ts`](../../../src/web/client/boot.ts) calls in an
order written out in full; `app.ts` comes last. Values that several modules
change live in `store.ts`, and `byId()` names an element written in `index.html`:
[`tests/clientDom.js`](../../../tests/clientDom.js) checks that each one exists.

### Box layout

[`layoutPersistence.ts`](../../../src/web/client/layoutPersistence.ts) places
the boxes on a 48-column grid of square cells. The box being dragged follows the
pointer pixel for pixel, and a dashed slot, snapped to the grid, shows where it
will land. Everything else follows five rules:

- **no magnet** — a box that nothing bumps into does not move, and an empty space
  stays empty;
- **over free space**, the box snaps into it, or slides to the nearest free spot,
  without pushing anything;
- **over another box**, as soon as half of the smaller of the two is covered, the
  two **swap places**; if their sizes differ, whatever is in the way moves down,
  just enough;
- **a locked box never moves** — aiming at one is refused, and it stops a resize
  like a wall;
- **everything starts from the layout at the beginning of the gesture** — going
  back puts the neighbours back in place, and Escape cancels.

Neighbours only rearrange after 150 ms of the same decision: sweeping across the
dashboard in one quick gesture does not jostle it. The previous system
recomputed everything on every movement from the layout it had just jostled,
then packed every box towards the top — including the one just dropped.

The placement engine, `layoutEngine`, is pure: no DOM, no storage.
[`tests/cardLayout.js`](../../../tests/cardLayout.js) checks it outside the
browser, randomly drawn layouts included. Two pitfalls lie in the style sheets,
and neither shows in a diff:

- animations go through `translate`, `scale` and the Web Animations API, never
  through `transform`. `.card` declares an `!important` transition on
  `transform`, which beats any transition set inline: that is what made moves
  instantaneous;
- a resized box stretches through negative margins, never through an explicit
  width. That width would count towards the size of the `1fr` columns, which
  would all widen for the duration of the gesture and make the grid overflow.

A cell follows the width of the window, the content of a box does not. Where a box
would be shorter than its content, `stretchToFit` inserts rows across the whole
grid: aligned edges stay aligned, and the saved layout is left alone.
`savedAfterGesture` then turns a gesture made on the stretched grid into positions
to save. [`tests/layout.js`](../../../tests/layout.js) checks it in a real browser,
from 390 to 2560 px wide.

### Unfinished split

[`app.ts`](../../../src/web/client/app.ts) is still 3,900 lines long and concentrates
responsibilities that the other modules have begun to take over: personal
playback and the crossfade, above all.

### Duplication to watch

`formatMs` in
[`player.ts`](../../../src/web/client/player.ts) must stay aligned with
`formatMs` from [`src/utils/duration.ts`](../../../src/utils/duration.ts): it is
the client that renders the timeline, from milliseconds and not from the string
sent by the server.
