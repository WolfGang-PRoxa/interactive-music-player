# 08 — Protokollierung

[← Inhalt](README.md)

---

## Verwendung

```js
const log = require('../utils/logger');   // Pfad relativ zur Datei

log.debug('[Ducking Debug] Détection parole - Début');
log.info('[Player] ▶ En lecture : ' + track.title);
log.success('[Bot] Connecté à Discord');
log.warn('[Upload] Extension refusée : ' + name);
log.error('[Player] Erreur de lecture :', err);   // ein Error behält seinen Stack
```

**`console.*` darf in `src/` nicht mehr verwendet werden** (außer in
`web/public/`, das im Browser läuft). Der Logger ist der einzige Einstiegspunkt.

---

## Stufen

| Stufe | Schwere | Verwendung |
|---|---|---|
| `debug` | 10 | Innere Spuren, Diagnose-Einzelheiten |
| `info` | 20 | Normaler Ablauf |
| `success` | 20 | Bemerkenswert gelungener Schritt — eine Spielart von `info`, in der Anzeige unterschieden |
| `warn` | 30 | Nicht blockierende Auffälligkeit |
| `error` | 40 | Fehlschlag |

`LOG_LEVEL` legt die Schwelle fest (Vorgabe `debug`, es kommt also alles durch).
`success` teilt die Schwere von `info`: eine Filterung auf `info` behält beide.

Ausgaben der Schwere `warn` und darüber gehen auf `stderr`, die übrigen auf
`stdout`.

---

## Was dieses Modul ersetzt hat

Früher **ersetzte** [`WebServer.js`](../../../src/web/WebServer.js) beim Laden
des Moduls **`console.log`, `console.warn`, `console.error` und
`console.info`**, um die Meldungen aufzufangen und ans Dashboard zu schicken.
Daraus folgten zwei Mängel.

**Eine umgekehrte Kopplung.** Das Web-Modul steuerte die Protokollierung der
gesamten Anwendung. `WebServer` zu laden hatte die Nebenwirkung, `console`
global zu verändern.

**Eine aus dem Text erratene Stufe.** Die Stufe wurde durch Suche nach
Teilzeichenketten abgeleitet:

```js
else if (u.includes('WARN') || u.includes('WARNING') || u.includes('ATTENTION'))
    detectedLevel = 'WARN';
```

Eine völlig gewöhnliche französische Meldung, die „attention" enthielt, wurde
damit als Warnung eingestuft. Dieselbe Heuristik bestand **ein zweites Mal** auf
der Client-Seite, in `logs.js`, wo sie die Stufe jedes `INFO`-Eintrags
überschrieb.

Die Stufe wird nun an der Aufrufstelle festgelegt, und beide Heuristiken wurden
entfernt.

---

## Architektur

Der Logger ist **eigenständig**: er hängt in keiner Weise vom Webserver ab. Die
Kopplung ist umgekehrt — `WebServer` abonniert ihn.

```
   Module der Anwendung
          │  log.info(...)
          ▼
   ┌──────────────┐
   │   Logger     │
   └──────┬───────┘
          ├──► process.stdout / stderr        (Terminal)
          ├──► Verlauf im Speicher (200)       (neue Clients)
          ├──► Abonnenten                      (WebServer → WebSocket)
          └──► Puffer → logs/interactive-music-player.log (gebündelt, rotiert)
```

### Abonnement

```js
log.subscribe((entry) => { /* entry = { timestamp, level, text } */ });
```

Liefert eine Funktion zum Abbestellen zurück. `WebServer` nutzt sie in seinem
Konstruktor, um jeden Eintrag an die verbundenen WebSocket-Clients zu senden.

`log.getHistory()` liefert die letzten 200 Einträge, die beim Verbinden eines
Clients unter dem Typ `logsHistory` gesendet werden.

### Aufbereitung der Argumente

| Typ | Darstellung |
|---|---|
| `string` | unverändert |
| `Error` | `err.stack`, Meldung und Stack bleiben erhalten |
| Objekt | `util.inspect(obj, { depth: 2, breakLength: Infinity })`, auf einer Zeile |
| sonstiges | `String(arg)` |

Die Behandlung von `Error`-Werten ist eine bemerkenswerte Korrektur: die alte
Aufbereitung verwendete `JSON.stringify`, das einen `Error` auf `{}`
zusammenschrumpfen lässt. Das Dashboard zeigte daher nichts Brauchbares an, um
eine Störung einzugrenzen.

### Schreiben auf die Festplatte

Eine einzige Datei, rotiert, nach dem Standard „Fehler und Protokolle“ der Apps
des Autors ([`logCore.js`](../../../src/utils/logCore.js)):

- `interactive-music-player.log`, dann `.1.log` und `.2.log`: je etwa 1 MB,
  höchstens drei Dateien; darüber hinaus entfällt die älteste;
- im Datenordner: `%APPDATA%\Interactive Music Player\logs` für die
  Desktop-App, `data/logs` für einen Klon des Repositorys.

Bot und Desktop-App schreiben **in dieselbe Datei**: Die Größe wird vor jedem
Schreiben neu gelesen, damit eine Rotation des einen vom anderen gesehen wird.
Die App fügt ihre eigenen Zeilen hinzu (`[app]`, `[window]`) und das, was der
Bot-Prozess auf seine Ausgabe schreibt (`[node]`): ein fehlendes Modul, ein
Syntaxfehler, alles vor dem Öffnen des Protokolls. Unter der App gibt der Bot
nichts mehr auf seiner Standardausgabe aus, die niemand liest.

Die Zeilen werden **gebündelt**: Schreiben nach 250 ms oder 64 Einträgen.
`flush()` erzwingt das Schreiben und hängt an `process.on('exit')`.

Zeilenformat — Datum, Stufe, Version, Teil der App, Nachricht; der Rest einer
mehrzeiligen Nachricht wird um vier Leerzeichen eingerückt:

```
2026-12-11 15:02:11 ERROR v0.2.0 [bot] [WebServer] Play error: Error: …
    at …
```

### Geheimnisse

Nichts, was Zugang gewährt, erreicht die Festplatte oder das Terminal des
Dashboards: die Werte von Variablen, deren Name `TOKEN`, `SECRET`, `PASSWORD`
oder `KEY` enthält, das Dashboard-Token und die bekannten Formen (Discord-Token,
GitHub-Token, JWT, Cloudflare-Tunnel-Token, `Authorization`-Header,
`?token=`-Parameter). Der Benutzerordner wird zu `%USERPROFILE%`.

Die Protokolle der Versionen 0.1.0 und früher (eine Datei pro Start,
`latest.log`, `desktop-process.log`) werden beim ersten Start gelöscht.

---

## Konfiguration

`log.configure()` wird einmal aufgerufen, beim Laden von
[`WebServer.js`](../../../src/web/WebServer.js):

```js
log.configure({
  dir: (process.env.IMP_LOG_DIR || '').trim() || path.join(process.cwd(), 'data', 'logs'),
  level: process.env.LOG_LEVEL || 'debug',
  version: currentVersion().packageVersion || '?',
  echo: process.env.IMP_SUPERVISOR !== 'desktop',
});
```

`IMP_LOG_DIR` setzt die Desktop-App. Ohne Aufruf von `configure()` schreibt der
Logger nur auf die Standardausgabe. Das ist bei
[`deploy-commands.js`](../../../src/deploy-commands.js) der Fall, das den
Webserver nicht lädt.

---

## Was der Benutzer sieht

Der Server benachrichtigt das Dashboard mit `webServer._sendError(notice, error)`:
`notice` trägt einen Übersetzungsschlüssel (`locales/*.json`), seinen
Ersatztext und seine Werte. Der Benutzer liest eine Nachricht in seiner Sprache,
die sagt, was passiert ist und was zu tun ist — nie eine technische Spur.

Bei einem **echten Fehlschlag** übergibt der Aufrufer auch den Fehler (den er
protokolliert hat): Die Kopiertaste der Benachrichtigung wird zu „Details
kopieren“ (Uhrzeit, Version, Nachricht, technischer Fehler ohne Geheimnisse; für
einen Gast nur dessen erste Zeile, ohne Pfade), und die Benachrichtigung bietet
„Protokoll öffnen“ im App-Fenster, anderswo „Problem melden“. Siehe
[`js/problems.js`](../../../src/web/public/js/problems.js).

„Problem melden“, in den Einstellungen und auf den Fehlerbildschirmen der App,
öffnet die „New issue“-Seite des Repositorys, ausgefüllt mit Version, System
und — nur für den Besitzer — den letzten 40 Zeilen des Protokolls
([`report.js`](../../../src/web/report.js), Route `/api/report`).

Unerwartete Fehler werden alle erfasst: die des Bots
([`index.js`](../../../src/index.js), der sie schreibt und dann anhält), die des
Hauptprozesses der App und ihrer Fenster
([`journal.ts`](../../../desktop/src/main/journal.ts)), die des Browsers
(`clientErrors.js`).

---

## Protokolle auf der Client-Seite

Das Dashboard kann seine eigenen Meldungen über die WebSocket-Nachricht
`clientLog` an den Server zurückschicken:

```js
window.MusicPlayer.sendWS({ type: 'clientLog', data: { source: 'Video', message: '…' } });
```

Sie werden mit dem mitgelieferten Präfix auf Stufe `info` protokolliert und dann
wie jeder andere Eintrag weitergesendet.
