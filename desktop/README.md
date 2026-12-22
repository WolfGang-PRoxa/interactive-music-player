**English** · [Français](README.fr.md)

# Desktop app

The bot, packaged as a Windows and Linux app: an installer, an icon in the
notification area, the dashboard in its own window, and updates that install
themselves.

The bot stays what it is: a Node server. The app starts it, watches over it and
stops it, but the dashboard still opens in any browser — on this PC at
`http://localhost:3000`, or from a phone, another computer, a guest, exactly as
before.

---

## What it does

|                            |                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **No prerequisites**       | The bot runs on the app's own Node (Electron); the installer brings it with all its dependencies                                                        |
| **Guided first setup**     | Pasting the token is enough: it is checked with Discord, `.env` is written, the invite prepared                                                         |
| **Opens at once**          | The dashboard window appears as soon as the app starts; what needs Discord says to wait for the end of startup                                          |
| **Notification area**      | An icon lets you reopen, restart, shut down. Closing the window quits the app and shuts the bot down; a setting keeps it running with the window hidden |
| **Updates itself**         | Checks the releases at startup and every hour, downloads in the background, installs when the app closes                                                |
| **Start with the session** | A checkbox in the icon's menu: the bot starts in the background, with no window                                                                         |
| **A single instance**      | Reopening the app shows the one already running                                                                                                         |

There is no startup window: the app opens straight on the dashboard. For the
moment before the bot's server answers, the window shows a waiting page; then
the dashboard loads, with a banner until the bot is connected to Discord.

A status window only appears when there is no dashboard to show: first setup,
a failure, or a bot that was shut down. Closing it while nothing is running
quits the app. _Quit_ from the icon shuts the bot down gently — fade-out,
playback state saved — before closing.

### Updates

The whole app updates as one block — window, bot and dependencies — from the
GitHub releases, through electron-updater. By default:

| Setting                                         | Default    |
| ----------------------------------------------- | ---------- |
| Check automatically at startup, then every …    | every hour |
| Download automatically (differential)           | on         |
| Install when the app closes                     | on         |
| Show what's new after an update (the changelog) | on         |

These settings, _Check now_ and _Restart to install_ are in the dashboard's
general settings, **only in the app's window**: from a browser or a phone, the
dashboard just shows the version. The icon's menu also offers _Check for
updates_ and, once a version is ready, _Restart to install_; a notification
says when it is. Restarting to install first shuts the bot down gently, then
the app installs silently and starts again.

### Coming from 0.0.7

0.0.7, the first desktop app (Tauri), could not update itself: 0.1.0 is
installed once by hand. Its installer removes the old program files from
`%LOCALAPPDATA%\Interactive Music Player\` and their registry keys, **without
ever running the old uninstaller**, which offered to delete the data. On first
launch, the app then:

1. copies `.env` and `data\` from
   `%LOCALAPPDATA%\com.wolfgangproxa.interactive-music-player\bot\` to the new
   folders, checks every copied file, and moves the cache, uploads and
   downloads; nothing already there is overwritten;
2. takes over starting with the session;
3. deletes what can be rebuilt: the old code, `node_modules`, the downloaded
   versions and the bundled Node.

The old `.env` and `data\` stay as a backup until _Delete the old copy_, in the
general settings. A copy that fails deletes nothing and is retried on the next
launch.

---

## Closing the window

On a new install, closing the window quits the app: the bot shuts down gently,
with a fade-out and the playback state saved. The
_Closing the window keeps the app in the notification area_ setting, in the general settings, hides the window instead, and the music
goes on. An install from before this change keeps the setting it had.

## Theme

_Match Windows_ by default: the status window, the waiting page and the
dashboard follow the system theme, without a restart. _Light_ and _Dark_ are
chosen in the dashboard's general settings, which pass the choice on to the app
(`desktop.json`, key `theme`).

---

## Installing: the Windows warning

The installer **is not signed**: a code-signing certificate costs several
hundred euros a year, which makes no sense for a free project. Windows
SmartScreen therefore shows, on first launch, "Windows protected your PC" and
an unknown publisher.

To install anyway: **More info**, then **Run anyway**. The browser may also ask
you to confirm the download (_Keep_). Updates install silently afterwards.

On Linux, the AppImage only needs to be made executable (`chmod +x`, or
_Properties → Allow executing_). Depending on the distribution, the
notification area needs the _AppIndicator_ extension (GNOME) and the AppImage
the `libfuse2` library.

Each file is built by the public workflow
[`.github/workflows/desktop.yml`](../.github/workflows/desktop.yml), from the
code in this repository: every file attached to a release links back to the run
that produced it, in the _Actions_ tab.

---

## Where the files are

| What                                                 | Windows                                             |
| ---------------------------------------------------- | --------------------------------------------------- |
| The program (replaced by each update)                | `%LOCALAPPDATA%\Programs\interactive-music-player\` |
| `.env`, playlists, settings, sessions, `logs\`       | `%APPDATA%\Interactive Music Player\`               |
| App settings (updates, window)                       | `%APPDATA%\Interactive Music Player\desktop.json`   |
| Preload cache, uploaded files, downloads, Chromium's | `%LOCALAPPDATA%\Interactive Music Player\`          |

On Linux: `~/.config/Interactive Music Player/` and
`~/.local/share/Interactive Music Player/`. Nothing goes to _Documents_, and an
update never touches the data.

The log, `logs\interactive-music-player.log`, is shared by the app and the bot:
three rotated files of about 1 MB, the date, level and version on every line,
no token or password. "Open the log" is in the icon's menu, on the failure
screens and in the dashboard's settings, beside "Report a problem".

The dashboard's general settings open the data folder and the files folder
(uploads, downloads, cache), and move the files folder: "Move…" picks the new
place, and the files go there the next time the bot starts (copied and checked
first when it is another drive; nothing is deleted if anything fails).

### The bundled bot, and only that one

The app only runs the bot it brings. Up to 0.5.0, it could also run a copy of
the code (_Use an existing install…_). That choice is gone: on first launch, the
`.env`, `data/` and files of such a copy are taken over into the app's folders,
every file checked, and the original folder is left untouched. If the app
already had data of its own, it is set aside next to it, in
`before-adoption-…`.

### A bot already running

If a bot already answers on the dashboard's port — started from a terminal,
for example —, the app attaches to it without starting a second one, and opens
its dashboard; restarting or shutting it down stays in the icon's menu.

---

## Building

The Windows installer is built on Windows, the AppImage on Ubuntu, by the
workflow [`.github/workflows/desktop.yml`](../.github/workflows/desktop.yml):
on every change to `desktop/` pushed to `main`, and on demand from the
_Actions_ tab. Running it by hand with _release_ filled in (`v0.1.0`…) also
publishes the release, with the notes from `.github/releases/<tag>.md`,
`latest.yml` and `latest-linux.yml` for the updater, and a `SHA256SUMS.txt`
file.

Locally, with Node 24:

```bash
cd desktop
npm ci
npm run dist:win      # Windows: type check, tests, build, bot staging, NSIS installer → dist/
npm run dist:linux    # Linux: the same, AppImage → dist/
```

`npm run stage` prepares the bundled bot in `desktop/.bot/`: its code tracked
by Git and its production dependencies. It runs on the target platform: npm
downloads there the binaries specific to each one (FFmpeg, yt-dlp, DAVE
encryption).

### Developing

```bash
cd desktop
npm ci
npm run dev           # the app, reloaded on change
npm test              # vitest
npm run typecheck
```

In development, the app runs the repository itself, with the machine's Node, and
the dashboard shows "DEV" so that it is not mistaken for the installed app.
`IMP_BOT_ROOT` points to another bot folder. Updates and data takeovers only
apply to the installed app.

---

## How it is built

```
desktop/
├── electron-builder.yml    Installer, AppImage, release files
├── build/                  Icons, installer.nsh (0.0.7 cleanup)
├── scripts/stage-bot.js    Prepares the bundled bot
├── src/
│   ├── main/
│   │   ├── index.ts        Windows, tray, IPC, updates and dashboard bridge
│   │   ├── supervisor.ts   Bot lifecycle: preparation, launch, watch, shutdown
│   │   ├── botLayout.ts    Which bot folder, which Node, which environment
│   │   ├── updater.ts      Update checks, download, install
│   │   ├── migration.ts    Taking over the 0.0.7 data
│   │   ├── cloneAdoption.ts Taking over the data of a copy of the code
│   │   ├── settings.ts     desktop.json
│   │   ├── paths.ts        Light and heavy data folders
│   │   ├── endpoint.ts     Dashboard port, address and commands
│   │   ├── discord.ts      Token check, invite
│   │   ├── envFile.ts      Reading and writing .env
│   │   ├── autostart.ts    Starting with the session
│   │   └── tray.ts         Notification area icon and menu
│   ├── preload/            Bridges of the status window and the main window
│   ├── renderer/           Status window and waiting page
│   └── shared/view.ts      The snapshot the status window draws
└── tests/                  vitest
```

The status window decides nothing: the app sends it a full snapshot on every
change, and it sends back the ID of the clicked button. The dashboard is loaded
from the bot's server; the only app commands it reaches are the update settings
(`window.impDesktop`), and the app answers them only for the dashboard it
loaded itself.

### The contract with the bot

The app sets these variables in the bot's environment:

- `AUTO_OPEN_DASHBOARD=false` — the dashboard opens in the app, not in a tab;
- `IMP_SUPERVISOR=desktop` — to restart, the bot exits with code 75 and the
  app relaunches it with `IMP_RESTART=1`. See
  [`src/utils/supervisor.js`](../src/utils/supervisor.js);
- `IMP_PACKAGED=1` — a published version, shown as such in the dashboard;
- `IMP_HEAVY_DIR` — the folder for the cache, uploads and downloads;
- `ELECTRON_RUN_AS_NODE=1` — the app's executable behaves as Node.

The bot runs in the light data folder, where it finds `.env` and `data/`. The
rest goes through the port that opens as soon as the bot's process starts
(before Discord), `/api/clients` for the dashboard's address, and the
WebSocket for `shutdownBot`.
