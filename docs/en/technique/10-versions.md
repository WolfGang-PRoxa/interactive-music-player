# 10 — Versions

[← Contents](README.md)

An installation holds a single version of the bot: the one the desktop app
shipped. There is no longer a catalogue of releases nor any switching between
versions from the dashboard; the app updates all in one go, window, bot and
dependencies together, from the GitHub releases.

---

## One app, one version

The bot's code and its `node_modules` ship inside the program folder, under
`resources/bot/`, and are replaced on every update. Nothing is copied
elsewhere: the data lives apart and is never touched.

[`src/utils/version.ts`](../../../src/utils/version.ts) reads the version from
the `package.json` shipped with the code. The app sets `IMP_PACKAGED=1` in the
bot's environment: it then shows by its number, `v0.1.0` for instance. Without
it, this is code being written, shown as `DEV (0.1.0)`.

## Updates

The app ([`desktop/`](../../../desktop/)) relies on electron-updater, like the
same author's other desktop apps. Its settings show in the General Settings,
under the version, only in the app's window; from a browser, only the version
is visible.

| Setting | Default |
|---|---|
| Check at startup, then at regular intervals | On, every hour |
| Download automatically, in the background | On |
| Install when the app closes | On |
| Show what's new after an update | On |
| “Check now” and “Restart to install” | Always offered |

Before installing, the bot shuts down gently: a fade, then the playback state is
saved and resumed at the next launch.

## Where data lives

| What | Where |
|---|---|
| `.env`, settings, playlists, sessions, logs | `%APPDATA%\Interactive Music Player\` |
| Uploads, preload cache, downloads | `%LOCALAPPDATA%\Interactive Music Player\` |
| App settings | `%APPDATA%\Interactive Music Player\desktop.json` |
| Program | `%LOCALAPPDATA%\Programs\interactive-music-player\` |

The bot is launched with the first folder as its working directory: everything
resolved from `process.cwd()` finds `.env` and `data/` there. The second is
pointed out by `IMP_HEAVY_DIR`, read by
[`src/utils/dataDirs.ts`](../../../src/utils/dataDirs.ts). On first launch,
0.1.0 takes over the data of 0.0.7, kept under
`%LOCALAPPDATA%\com.wolfgangproxa.interactive-music-player\bot\`.

## In development

Launched from the code (`npm start`, or `npm run dev` in `desktop/`), the bot
keeps `.env` and `data/` at the root of the repository, and the dashboard shows
"DEV". That is the only development version: what gets distributed is always the
installed app, which only launches the bot it comes with.

## When changing things

- Resolve a data path from `process.cwd()` or `dataDirs`, never from
  `__dirname`: that would be the program folder, replaced on every update.
- Heavy data (media, cache) goes through `dataDirs.heavyDir()`, to end up in
  `%LOCALAPPDATA%` rather than in the roaming profile.
