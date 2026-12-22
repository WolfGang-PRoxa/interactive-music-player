# 01 — Architektur

[← Inhalt](README.md)

---

## Verzeichnisbaum

```
src/
├── index.ts                  Einstiegspunkt: Discord-Client, Player, Ducking, Beenden
├── config.ts                 Konstanten und Vorgabewerte (zur Laufzeit unverändert)
├── deploy-commands.ts        Skript zur Registrierung der Slash-Befehle
│
├── audio/
│   ├── PlaybackSession.ts    Wiedergabezustand je Server (deklariertes Schema)
│   ├── DuckingManager.ts     Spracherkennung → Steuerung der Lautstärke
│   ├── VolumeController.ts   Allmähliche Blenden auf dem Audioknoten
│   ├── PlayerEvents.ts       Ereignis-Listener von discord-player
│   ├── PresenceManager.ts    Kommen und Gehen des Bots je nach Kanalbelegung
│   ├── PreloadManager.ts     Festplatten-Cache der entfernten Titel
│   ├── rangeStream.ts        Abschnittsweises Laden, um die Drosselung zu umgehen
│   ├── LocalFilePlayer.ts    Hilfsmittel zum Durchsuchen von Audioordnern
│   ├── LoudnessAnalyzer.ts   LUFS-Messung einer Datei, mittels FFmpeg
│   ├── loudness.ts           Messung + Ziel → Verstärkung, ohne Audiowissen
│   ├── channelQueue.ts       Die Warteschlange, Sprachkanal für Sprachkanal abgelegt
│   ├── transitions.ts        Weichen zwischen zwei Titeln einer Wiedergabeliste
│   ├── videoSource.ts        Auflösung des Bildstroms eines Titels
│   ├── playbackSettings.ts   Geschwindigkeit und Mischeffekte, unabhängig vom Audioweg
│   └── mix/                  Mischbus: die gemeinsame Übertragung, zwei überlagerbare Spuren
│       ├── format.ts         PCM-Austauschformat und Aufteilung in Frames
│       ├── input.ts          Auflösung eines Titels zu einem FFmpeg-Eingang
│       ├── MixSource.ts      Ein dekodiertes Stück, mit Verstärkung und Filter
│       ├── MixBus.ts         Der dauerhafte Strom, der an Discord geht
│       ├── MixEngine.ts      Orchestrierung je Server und Steuerung der Warteschlange
│       ├── playerBridge.ts   Weiterleitung der Player-Methoden an den Bus
│       └── index.ts          Verzeichnis der Busse, einer je Server
│
├── broadcast/
│   └── BroadcastManager.ts   Übertragungsmodi, persönliche Kanäle
│
├── commands/                 Discord-Slash-Befehle (einer je Datei)
│
├── database/
│   ├── Database.ts           Einstellungen je Server + globale Wiedergabelisten
│   └── PlaybackStateManager.ts  Momentaufnahme und Wiederherstellung der Wiedergabe
│
├── utils/
│   ├── logger.ts             Protokollierung der Anwendung
│   ├── atomicJson.ts         Absturzsicheres Lesen/Schreiben von JSON
│   ├── mediaPaths.ts         Schutzgeländer für die dem Client gelieferten Pfade
│   ├── downloadDir.ts        Ordner, in den heruntergeladene Dateien geschrieben werden
│   ├── downloadFormats.ts    Angebotene Container → FFmpeg-Argumente
│   ├── mp3.ts                Analyse einer unvollständigen MP3, um ein Vorladen fortzusetzen
│   ├── artwork.ts            Ersatz-Cover, vom Bot statt von Dritten geliefert
│   ├── setAsideQueue.ts      Von einer Wiedergabeliste beiseitegelegte Warteschlange
│   ├── historyOrder.ts       Wiedereinfügen eines Verlaufs in eine LIFO-Schlange
│   ├── paths.ts              Vergleich und Bereinigung von Pfaden
│   ├── duration.ts           Formatierung und Auswertung von Dauern
│   ├── version.ts            Laufende Version, aus package.json gelesen
│   ├── dataDirs.ts           Ordner der leichten und schweren Daten
│   ├── embeds.ts             Discord-Einbettungen
│   └── permissions.ts        Prüfung von Discord-Berechtigungen
│
├── types/                  Zwischen Modulen geteilte Typen
│
└── web/
    ├── WebServer.ts          HTTP- + WebSocket-Server, Zusammenführung des Zustands
    ├── auth.ts               Zugangstoken (HTTP und WebSocket)
    ├── oauth.ts              Discord-OAuth2-Ablauf
    ├── sessions.ts           Kurzlebige Sitzungen je Tab
    ├── owner.ts              Konto, dem die Installation gehört
    ├── guests.ts             Buch der bereits erschienenen Gäste
    ├── permissions.ts        Was ein Gast tun darf
    ├── cloudflare.ts         Veröffentlichung des Dashboards im Internet
    ├── oauthRelay.ts         OAuth-Rückkehr-Relais der schnellen Freigabe
    ├── uploadService.ts      Annahme und Einbindung der importierten Dateien
    ├── chunkedUpload.ts      In Stücken gesendete Dateien, wieder zusammengesetzt
    ├── routes/api.ts         HTTP-Routen (stream, download, upload, video-info)
    ├── routes/auth.ts        Authentifizierungsablauf eines Gastes
    ├── websocket/
    │   ├── wsHandler.ts      Router der WebSocket-Nachrichten
    │   ├── handlerUtils.ts   Von den Handlern gemeinsam genutzte Helfer
    │   └── handlers/         Ein Modul je Bereich + Routing-Tabelle
    ├── client/                Dashboard, in TypeScript
    └── public/               Seite, Stile, Sprachen und Bilder
```

Der zur Laufzeit angelegte Ordner `data/` ist nicht versioniert:

```
data/
├── settings.json           Einstellungen je Server + globale Wiedergabelisten
├── playback_state.json     Letzter bekannter Wiedergabezustand
├── dashboard-token         Beim ersten Start erzeugtes Zugangstoken
├── owner.json              Konto, dem die Installation gehört
├── guests.json             Buch der bereits erschienenen Gäste
├── sessions.json           Offene Discord-Sitzungen
├── uploads/                Importierte Dateien, nach Prüfsumme benannt
├── cache/                  Vorgeladene entfernte Titel als MP3
├── downloads/              Heruntergeladene Dateien, wenn kein anderer Ordner gewählt ist
└── logs/                   interactive-music-player.log, rotiert (3 × 1 MB)
```

Die Desktop-Anwendung legt diese Daten anderswo ab: `.env` und `data/` in
`%APPDATA%\Interactive Music Player`, `uploads/`, `cache/` und `downloads/` in
`%LOCALAPPDATA%\Interactive Music Player` (oder dem in ihren Einstellungen
gewählten Dateiordner), das Protokoll in `%APPDATA%\Interactive Music Player\logs`.
Siehe [10 — Versionen](10-versions.md).

Der Ordner `tools/` trägt nichts, was der Bot lädt: `keep-voice-receiver.js`, an
die Installation der Abhängigkeiten gehängt (siehe [03](03-ducking.md)), und
`oauth-relay/`, das Relais der Discord-Anmeldung (siehe
[11](11-acces-distant.md)).

**Wer den Bot startet.** Die Desktop-Anwendung, und nur sie: sie prüft die
Konfiguration, wählt das Node, überwacht den Prozess und hält ihn an. Wie sie
arbeitet, steht in [`desktop/README.md`](../../../desktop/README.md). Als bereit
gilt ihr der Bot, sobald der Port des Dashboards antwortet, den der Bot vor der
Verbindung mit Discord öffnet (`webServer.listen` in `src/index.ts`), und an einen
bereits laufenden Bot hängt sie sich an, statt einen zweiten zu starten.

`GET /api/clients` nennt ihr die Zahl der verbundenen Dashboards und die Adresse,
unter der sie das eigene öffnet, die von `oauth.publicUrl()`, wo die
Discord-Sitzung lebt. Neustart und Ausschalten nehmen den Kanal des Dashboards,
einen authentifizierten WebSocket
(`src/web/websocket/handlers/systemHandlers.ts`): sie ein zweites Mal über HTTP
freizugeben, hätte die Angriffsfläche ohne Nutzen vergrößert.

In der Entwicklung startet `npm start` den Bot allein, in einem Terminal.

---

## Startsequenz

`npm start` führt [`src/index.ts`](../../../src/index.ts) in dieser Reihenfolge
aus:

**1. Windows-Korrektur.** Vor jedem `require` wird `child_process.spawn`
umhüllt, um `windowsHide: true` zu erzwingen. Ohne dies lässt jeder Aufruf von
FFmpeg oder yt-dlp ein Konsolenfenster erscheinen. Die Korrektur muss den
übrigen Importen vorausgehen, um auch Fremdbibliotheken abzudecken.

**2. Registrierung der Geschwindigkeitsfilter.** 286 FFmpeg-Filter `speed_x_xx`
werden deklariert (siehe
[02 — Audiowiedergabe](02-lecture-audio.md#wiedergabegeschwindigkeit)).

**3. Prüfung der Umgebung.** Ein fehlendes `DISCORD_TOKEN` bricht den Start ab.

**4. Erzeugung des Discord-Clients** mit den Intents `Guilds`,
`GuildVoiceStates` und `GuildMessages`.

**5. Öffnen des Webservers** (`webServer.listen`), dann Laden der Befehle aus
`src/commands/`. Das Dashboard wird ab hier ausgeliefert, im Zustand _Start_:
bis `ClientReady` werden WebSocket-Nachrichten und HTTP-Routen, die Discord,
eine Warteschlange oder den Player brauchen, zurückgestellt, und die Seite zeigt
ein Banner (siehe [05](05-tableau-de-bord.md)). Die Desktop-App öffnet ihr
Fenster so in ein bis zwei Sekunden.

**6. Initialisierung von discord-player**, Registrierung der Extraktoren, der
Ereignis-Listener und des Vorlade-Managers.

**7. Verbindung zu Discord.** Beim Ereignis `ClientReady`:
- Bekanntgabe der laufenden Version;
- Wahl des Eröffnungskanals — der Favorit beim Einschalten, der zuletzt besuchte
  bei der Wiederaufnahme (siehe [06](06-persistance.md#database));
- der Webserver erhält den Client, hebt die Startsperre auf und bedient die
  inzwischen geöffneten Dashboards (`webServer.start`);
- Wiederherstellung des gesicherten Wiedergabezustands, das Vorladen bis zum
  Ende ausgesetzt;
- Einplanung der regelmäßigen Sicherung (alle 5 s) und des Sicherheitsnetzes der
  Anwesenheitsregel (alle 30 s).

```
index.js
  ├─ patch spawn (win32)
  ├─ dieLoudly : uncaughtException, unhandledRejection
  ├─ AudioFilters : speed_0_20 … speed_3_05, muffled
  ├─ installBridge()            (discord-player-Knoten → Mischbus)
  ├─ new Client(...)
  ├─ webServer.listen(PORT, HOST)   (Dashboard ausgeliefert, „Start")
  ├─ loadCommands()
  ├─ initPlayer()
  │    ├─ extractors.register(Youtubei, Spotify, SoundCloud, AppleMusic, Attachment)
  │    ├─ registerPlayerEvents()
  │    └─ preloadManager.init()
  └─ client.login()
       └─ ClientReady
            ├─ versionLabel()
            ├─ database.applyStartupChannel({ resuming })
            ├─ webServer.start(client, PORT, HOST)   (Sperre aufgehoben)
            ├─ playbackStateManager.restoreAll()
            │    └─ finally : preloadManager.setSuspended(false)
            ├─ presenceManager.evaluate(guildId)   (für jeden Server)
            ├─ setInterval(saveState, 5000)
            └─ setInterval(presence.evaluate, 30000)
```

Das Vorladen bleibt während der gesamten Wiederherstellung ausgesetzt: es
entfernt aus dem Cache jeden Titel, der in den Schlangen fehlt, und diese sind
erst vollständig, wenn `restoreAll()` beendet ist. Die anschließende
Anwesenheitsschleife holt jene nach, die währenddessen einen Kanal betreten
haben — kein Sprachereignis wird sie nachträglich melden.

---

## Abhängigkeitskarte

Die Pfeile weisen vom Verbraucher zum Anbieter.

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

`utils/` hängt von nichts anderem ab als von `config.ts`. Es ist die
Blattschicht: alles darf sie importieren, ohne Gefahr eines Zyklus.

**Zwei Zyklen bestehen** und werden durch `require()`-Aufrufe aufgelöst, die in
die Funktionen hinein verschoben sind:

- `DuckingManager` → `WebServer` (um den Zustand bei Spracherkennung erneut zu
  senden);
- `PlayerEvents` → `WebServer` → `wsHandler` → Handler → `PlaybackStateManager`.

Diese `require()`-Aufrufe im Rumpf sind gewollt. Sie an den Dateikopf zu
verschieben würde ungelöste zirkuläre Importe erzeugen.

`src/index.ts` lädt seine Module ebenfalls über `require()`, aus einem anderen
Grund: ihre Reihenfolge zählt (versteckte Fenster unter Windows, dann `.env`,
dann `file-type`, dann die Accessoren von `GuildQueue`), und `import`-Anweisungen
würden alle an den Dateianfang gehoben. Diese `require()`-Aufrufe sind typisiert
(`require('./x') as typeof import('./x')`).

---

## Lebenszyklus einer Wiedergabe

Beispiel: ein Benutzer startet einen Titel vom Dashboard aus.

```
Browser ─────WS {type:'play', data:{query}}──► wsHandler
                                                  │
                                     handlers/playbackHandlers.handlePlay
                                                  │
                              ┌───────────────────┼────────────────────┐
                              ▼                   ▼                    ▼
                    searchLocalAwareTrack   queue.connect()      queue.play()
                    (Extraktoren)           (Sprachkanal)              │
                                                                      ▼
                                                          discord-player → FFmpeg
                                                                      │
                                                        Ereignis 'playerStart'
                                                                      │
                              ┌───────────────────────────────────────┤
                              ▼                                       ▼
                     client.setupDucking()                  webServer.broadcastState()
                     (VolumeController + DuckingManager)              │
                                                                      ▼
                                                             Browser ◄──WS {type:'state'}
```

---

## PlaybackSession

discord-player stellt je Server ein `GuildQueue`-Objekt bereit. Das Projekt
hängte ihm seine eigenen Eigenschaften unmittelbar an, ohne Kapselung:

| Eigenschaft | Rolle |
|---|---|
| `virtualCurrentTrack`, `virtualTracks`, `virtualHistory` | Virtueller Player des persönlichen Modus |
| `virtualIsPlaying`, `virtualIsPaused`, `virtualProgressMs`, `virtualLastUpdated` | Zustand des virtuellen Players |
| `channelStates` | Wiedergabe-Momentaufnahme je Sprachkanal |
| `activeChannelId` | Als aktiv geltender Kanal |
| `silencePlayer`, `silenceStream` | Stille-Sender des persönlichen Modus |
| `transitioningToEveryone`, `transitionTrack`, `transitionTargetProgress` | Wechsel persönlich → gemeinsam |
| `isPendingTransition`, `transitionTimeout` | Sperre gegen doppelten Sprung |
| `restorePaused`, `restoreProgress`, `restoreShouldBePaused` | Wiederherstellung beim Start |
| `isMixFadingOut`, `mixAppliedTrackId`, `trackStartedAt` | Übergang im DJ-Stil |
| `absentEmptyChannel`, `frozenPositionMs`, `frozenIsPlaying` | Eingefrorene Wiedergabe, während der Bot aus einem leeren Kanal fort ist |
| `pauseOnNextTrack` | Aufgeschobene Pause |

**Warum das ein Problem war.** Keine dieser Eigenschaften war irgendwo
deklariert: ihr Vorhandensein ließ sich nur durch Lesen der Zugriffsstellen
entdecken. Jeder Lesevorgang musste sich absichern
(`if (!queue.virtualTracks) queue.virtualTracks = []` — 18 Vorkommen). Ein
Versionssprung von discord-player, der einen gleichlautenden Namen einführt,
hätte den Bot stillschweigend zerstört.

### Der Zustand gehört nunmehr dem Projekt

[`PlaybackSession`](../../../src/audio/PlaybackSession.ts) deklariert die 26
Eigenschaften in einem einzigen `SCHEMA`, mit Typ und Anfangswert. Der Zustand
lebt in diesem Objekt; die Warteschlange besitzt ihn nicht mehr.

```
   queue.virtualTracks
          │  auf GuildQueue.prototype eingerichteter Zugriff
          ▼
   session.virtualTracks        ← PlaybackSession, dem Projekt gehörend
```

**Zuordnung per `WeakMap`.** Die Sitzung ist an das Warteschlangenobjekt
gebunden, nicht an die `guildId`: eine neue Warteschlange beginnt mit einem
frischen Zustand — dasselbe Verhalten wie zuvor — und der Zustand wird mit ihr
freigegeben, ohne Speicherleck.

**Zugriffe auf dem Prototyp.** Sie erfassen sämtliche Warteschlangen, gleich auf
welchem Weg sie entstanden sind, auch jene, die discord-player selbst erzeugt —
außer Reichweite eines Abfangens von `queues.create()`. Die Eigenschaften sind
**nicht aufzählbar**: sie tauchen in einer versehentlichen Serialisierung der
Warteschlange nicht mehr auf.

### Einheitliche Schnittstelle

Die Sitzung stellt Zugriffe bereit, die den Unterschied zwischen gemeinsamem und
persönlichem Modus verbergen:

| Methode | Ersetzt |
|---|---|
| `getCurrentTrack()` | `isPersonal ? queue.virtualCurrentTrack : queue.currentTrack` |
| `getTracks()` | `isPersonal ? queue.virtualTracks : queue.tracks.toArray()` |
| `getHistory()` | `isPersonal ? queue.virtualHistory : queue.history.tracks.toArray()` |
| `getIsPlaying()` / `getIsPaused()` | Verzweigung Modus + Übergang |

Verwendet von `PreloadManager.getActivePreloadTracks` und
`WebServer.getPlaybackPosition`.

`isFrozen()` tritt zu dieser Verzweigung hinzu. Hat sich der Bot aus einem von
seinen Menschen geleerten Kanal zurückgezogen, bleibt die Schlange im Speicher
am Leben, doch der discord-player-Knoten ist mit der Sprachverbindung
verschwunden: die Position kommt nicht mehr von ihm, sondern aus
`frozenPositionMs`. Das Einfrieren verlangt beides — die gesetzte Markierung
**und** das Fehlen einer Verbindung —, denn die Markierung kann gesetzt bleiben,
wenn der Bot bereits zurück ist, und ein „eingefroren“ würde das Dashboard dann
auf eine Position vor seiner Rückkehr festnageln, während der Ton weiterläuft.

### Verbleibende Migration

Die 375 bestehenden Zugriffsstellen arbeiten weiterhin über die Zugriffe: die
Schreibweise `queue.virtualTracks` ist unverändert, nur die Speicherung ist
umgezogen. Ihre Umschreibung auf `session.virtualTracks` und anschließend das
Entfernen der Zugriffe kann Datei für Datei geschehen — der wesentliche Gewinn
(deklariertes Schema, gesicherte Anfangswerte, Schutz vor Namenskollisionen) ist
bereits eingefahren.

---

## Worauf bei Änderungen zu achten ist

**Einen Discord-Befehl hinzufügen** — eine Datei in `src/commands/` anlegen, die
`{ data, execute }` exportiert, und anschließend `npm run deploy` erneut
ausführen. Der Lader von [`index.ts`](../../../src/index.ts) enthält einen fest
verdrahteten Sonderfall für `queue.ts`, das fünf Befehle exportiert.

**Eine WebSocket-Nachricht hinzufügen** — siehe
[05 — Dashboard](05-tableau-de-bord.md#eine-nachricht-hinzufügen).

**Eine dauerhafte Einstellung hinzufügen** — sie in `_defaults()` in
[`Database.ts`](../../../src/database/Database.ts) eintragen; bereits
registrierte Server erben den Vorgabewert beim Lesen automatisch.
