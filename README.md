**English** · [Français](README.fr.md)

# Interactive Music Player

Discord music bot with **automatic volume lowering when someone speaks**
(_ducking_) and a **real-time web dashboard**.

The music drops as soon as someone starts talking in the voice channel, then
comes back up gradually once silence returns — no intervention, no noticeable
latency.

```
┌─────────────────────────────────────────────────────────────┐
│  ♪ Music at 70 %                                            │
│  ─────────────────────────────────────────────              │
│                    🗣  someone speaks                       │
│  ♪ Music at 14 %   ╲___________________╱   ← 200 ms fade    │
│                          800 ms of silence                  │
└─────────────────────────────────────────────────────────────┘
```

---

## At a glance

|                            |                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------------- |
| **Configurable ducking**   | Adjustable level, hold time and fade length; participants can be excluded               |
| **Real-time dashboard**    | Full control, drag-and-drop queue, playlists, logs, statistics                          |
| **Two broadcast modes**    | In the voice channel, or in your own browser without disturbing the server              |
| **Many sources**           | YouTube, Spotify, SoundCloud, Apple Music, local files and folders                      |
| **Preloading**             | Upcoming tracks are cached: instant start, resilient to network drops                   |
| **Resume after restart**   | The bot picks up the interrupted track, at its exact position                           |
| **Speed and transitions**  | 0.20× to 3.05×; crossfade between tracks, by volume or with an effect                   |
| **Loudness (LUFS)**        | Loudness measured per track, adjustable to the decibel, and syncable to a common target |
| **No external dependency** | No database, no build step, no FFmpeg to install                                        |
| **Account and sync**       | Optional GitHub or Google sign-in: playlists and settings follow you on each PC         |

---

## Documentation

| For                                | Document                                                   |
| ---------------------------------- | ---------------------------------------------------------- |
| Using the bot and the dashboard    | **[User guide](docs/en/GUIDE.md)**                         |
| Understanding or changing the code | **[Technical documentation](docs/en/technique/README.md)** |

The technical documentation covers the [architecture](docs/en/technique/01-architecture.md),
the [audio chain](docs/en/technique/02-lecture-audio.md),
[ducking](docs/en/technique/03-ducking.md), the
[broadcast modes](docs/en/technique/04-diffusion.md), the
[dashboard](docs/en/technique/05-tableau-de-bord.md),
[persistence](docs/en/technique/06-persistance.md),
[security](docs/en/technique/07-securite.md),
[logging](docs/en/technique/08-journalisation.md) and
[configuration](docs/en/technique/09-configuration.md).

---

## Desktop app _(Windows, Linux)_

The easiest way: **the installer**. It brings the bot and its dependencies —
no prerequisites, the bot runs on the app's own Node —, then the app walks you
through the first setup, keeps the bot in the notification area and opens the
dashboard in its own window. It then **updates itself** from the releases. The
dashboard is still reachable from any browser, as before.

Everything is attached to the [releases](https://github.com/WolfGang-PRoxa/interactive-music-player/releases):

| System                   | File                                                 |
| ------------------------ | ---------------------------------------------------- |
| Windows 10 and 11        | `…-setup.exe`, the installer                         |
| Linux (any distribution) | `…-x86_64.AppImage`: make it executable, then run it |

Each file is built by the _Application de bureau_ workflow, and
`SHA256SUMS.txt` lists its fingerprint. All the details are in
[desktop/README.md](desktop/README.md).

> **The installer is not signed.** Windows SmartScreen shows "Windows protected
> your PC" on first launch: click **More info**, then **Run anyway**. See
> [why](desktop/README.md#installing-the-windows-warning).

---

## First launch

The app walks you through it: it starts nothing until the bot has its own
Discord application, which nobody can create for you.

1. On the [developer portal](https://discord.com/developers/applications),
   which the app opens for you, create an application (**New Application**),
   then the **Bot** tab → **Reset Token** → **Copy**.
2. Paste the token into the app. It is checked with Discord, the application ID
   is derived from it, and the configuration is written.
3. Click _Invite_ to add the bot to your server, permissions already ticked.

If Discord ever rejects the saved token, the app offers to redo this setup.

> **No privileged intent is required.** The bot only uses `Guilds`,
> `GuildVoiceStates` and `GuildMessages`, none of which is privileged. There is
> no need to enable _Presence_, _Server Members_ or _Message Content_.

Everything else is optional: the port, network exposure, local music folders and
logging are set in **Settings → Bot configuration**, or by hand in `.env`. See
the
[full variable reference](docs/en/technique/09-configuration.md#environment-variables).

The dashboard opens in the app's window. It only listens on the local machine,
and an **access token** protects it; to open it from a phone or another
computer, see [Dashboard access](docs/en/GUIDE.md#dashboard-access).

### Keyboard shortcuts

| Shortcut                                 | Effect                                         |
| ---------------------------------------- | ---------------------------------------------- |
| `Ctrl` + `,`                             | Open or close the settings                     |
| `F1`                                     | Open or close the documentation                |
| `Ctrl` + `F`                             | Go to the search field _(app)_                 |
| `Ctrl` + `W`                             | Close the window _(app)_                       |
| `Ctrl` + `=`, `Ctrl` + `-`, `Ctrl` + `0` | Enlarge, shrink or reset the interface _(app)_ |

The full list, video keys included, is in the settings.

---

## Updating

**Desktop app**: it updates itself. It checks the
[releases](https://github.com/WolfGang-PRoxa/interactive-music-player/releases)
at startup and then every hour, downloads the new version in the background and
installs it when it closes — or right away with **Restart to install**, in the
tray menu or the dashboard's general settings, where every option can be
changed. `.env`, playlists, settings and logs are kept: an update replaces the
app, never the data.

Coming from 0.0.7 (the first desktop app, which could not update itself):
install 0.1.0 once by hand. It removes the old program and takes over its data
on first launch; the old copy stays as a backup until you delete it from the
general settings.

---

## Where the data lives

| What                                                 | Desktop app (Windows)                             |
| ---------------------------------------------------- | ------------------------------------------------- |
| Configuration (`.env`)                               | `%APPDATA%\Interactive Music Player\`             |
| Settings, playback state, playlists, dashboard token | `%APPDATA%\Interactive Music Player\data\`        |
| Log (`interactive-music-player.log`, rotated)        | `%APPDATA%\Interactive Music Player\logs\`        |
| Preload cache, uploaded files, downloads             | `%LOCALAPPDATA%\Interactive Music Player\`        |
| App settings (updates, window)                       | `%APPDATA%\Interactive Music Player\desktop.json` |

On Linux, the desktop app uses `~/.config/Interactive Music Player/` and
`~/.local/share/Interactive Music Player/`. The program itself lives apart
(`%LOCALAPPDATA%\Programs\interactive-music-player\` on Windows) and is replaced
by each update. None of this is versioned, and nothing leaves the machine.

In the app's window, the dashboard's general settings open both folders, and
move the files folder (uploads, downloads, cache) elsewhere, another drive for
instance: the move happens the next time the bot starts, and playlists find
their uploads in the new place.

### Account and sync

Signing in is optional. In the dashboard's settings, **Account and sync** signs
the bot in with a GitHub or Google account (both can lead to the same account)
through the author's service, `imp.romainpiau.dev`. Playlists, per-track
settings (quality, measured loudness) and each Discord server's listening
settings then follow you on every PC signed in to that account. Uploaded files
stay on the PC that received them: on another PC, their tracks show as "file on
another PC". The bot token, the owner, guests and their rights never leave the
machine. The computer's key is kept in `data/sync-account.json`. Details:
[Privacy](PRIVACY.md#the-account-service-optional) and
[`cloudflare/`](cloudflare/README.md), the service's code.

---

## Commands

| Command                                       | Action                           |
| --------------------------------------------- | -------------------------------- |
| `/play query:<search, URL or path>`           | Plays or queues a track          |
| `/playlist path:<folder> [shuffle]`           | Loads a whole local folder       |
| `/queue [page]`                               | Shows the queue                  |
| `/pause` `/resume` `/skip` `/stop`            | Playback control                 |
| `/nowplaying`                                 | Current track and progress       |
| `/volume level:<0-100>`                       | Reference volume                 |
| `/ducking toggle\|level\|delay\|fade\|status` | Ducking settings                 |
| `/broadcast mode:<everyone\|personal>`        | Broadcast mode _(administrator)_ |

Details and examples in the [user guide](docs/en/GUIDE.md#complete-discord-command-reference).

---

## Structure

```
src/
├── index.ts          Entry point: Discord client, player, clean shutdown
├── config.ts         Constants and default values
├── audio/            Ducking, volume, player events, preloading
├── broadcast/        Broadcast modes, personal channels
├── commands/         Slash commands
├── database/         Settings and playback state
├── types/            Types shared between modules
├── utils/            Logging, atomic JSON, paths, durations
└── web/              HTTP + WebSocket server, API, dashboard

tools/                Discord sign-in relay, dependency install script
cloudflare/           Account and sync service (Cloudflare Worker, imp.romainpiau.dev)
data/                 Created at runtime, not versioned
docs/<language>/      User guide and technical documentation (fr, en, es, de)
```

Detailed tree and dependency map:
[01 — Architecture](docs/en/technique/01-architecture.md#directory-tree).

---

## Development

These commands are for working on the code. To use the bot, only the installer
is offered.

| Command                | Effect                                                             |
| ---------------------- | ------------------------------------------------------------------ |
| `npm install`          | Installs the dependencies (FFmpeg and yt-dlp included)             |
| `npm start`            | Starts the bot                                                     |
| `npm run dev`          | Starts with a restart on every file change                         |
| `npm run deploy`       | Registers the slash commands with Discord                          |
| `npm test`             | Runs all the automated tests                                       |
| `npm run test:layout`  | Opens the dashboard in a browser, from 390 to 2560 px wide         |
| `npm run check`        | Checks formatting (Prettier), code (ESLint) and types (TypeScript) |
| `npm run format`       | Formats the whole project with Prettier                            |
| `npm run lint`         | Runs ESLint alone                                                  |
| `npm run update-ytdlp` | Updates yt-dlp                                                     |

Continuous integration runs `npm run check`, `npm test` and
`npm run test:layout` on every push. The
last stage of the smoke test starts the real bot: it needs a `DISCORD_TOKEN` in
`.env` and reports itself as skipped without one.

The desktop app has its own [Building](desktop/README.md#building) section.
The version history is in [CHANGELOG.md](CHANGELOG.md).

---

## Troubleshooting

**The commands don't show up on Discord**
Restart the bot, and check that it was invited with the `applications.commands` scope. Without `GUILD_ID`, global propagation can take
an hour.

**The bot doesn't join the voice channel**
Check the _Connect_ and _Speak_ permissions on the channel, and that you are
connected to it yourself when you run the command.

**Ducking doesn't react**
A track must be playing — ducking is set up when a track starts, not on
connection. Then check `/ducking status`, and that the participant isn't
excluded from detection in the dashboard. See the
[diagnosis guide](docs/en/technique/03-ducking.md#diagnosis).

**The browser player refuses my local files**
Only files from the bot's folders or declared in `MEDIA_ROOTS` are served. See
[Security — path restriction](docs/en/technique/07-securite.md#path-restriction).

---

## License and terms

The code is released under the **[MIT](LICENSE)** license.

The bot is **self-hosted**: everyone creates their own Discord application and
runs their own instance, on their own machine. No data goes back to the author —
no telemetry, no statistics, no central server. No audio is recorded: ducking
only reads the "so-and-so is speaking" event, never what is said.

| Document         | English                      | Français                                     |
| ---------------- | ---------------------------- | -------------------------------------------- |
| Terms of service | **[TERMS.md](TERMS.md)**     | **[CONDITIONS.md](CONDITIONS.md)**           |
| Privacy policy   | **[PRIVACY.md](PRIVACY.md)** | **[CONFIDENTIALITE.md](CONFIDENTIALITE.md)** |
