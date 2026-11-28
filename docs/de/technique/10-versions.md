# 10 — Versionen

[← Inhalt](README.md)

Eine Installation trägt eine einzige Version des Bots: die, die die
Desktop-Anwendung mitgebracht hat. Es gibt keinen Katalog der Releases und
keinen Versionswechsel im Dashboard mehr; die Anwendung aktualisiert sich aus
einem Guss, Fenster, Bot und Abhängigkeiten zusammen, aus den GitHub-Releases.

---

## Eine Anwendung, eine Version

Der Code des Bots und seine `node_modules` liegen im Programmordner unter
`resources/bot/` und werden bei jedem Update ersetzt. Nichts wird anderswohin
kopiert: die Daten leben getrennt und werden nie angetastet.

[`src/utils/version.js`](../../../src/utils/version.js) liest die Version aus
der mitgelieferten `package.json`. Die Anwendung setzt `IMP_PACKAGED=1` in die
Umgebung des Bots: er zeigt sich dann mit seiner Nummer, etwa `v0.1.0`. Ohne
sie ist es Code in Arbeit, angezeigt als `DEV (0.1.0)`.

## Die Updates

Die Anwendung ([`desktop/`](../../../desktop/)) stützt sich auf
electron-updater, wie die anderen Desktop-Anwendungen desselben Autors. Ihre
Einstellungen erscheinen in den Allgemeinen Einstellungen unter der Version,
nur im Fenster der Anwendung; im Browser ist nur die Version zu sehen.

| Einstellung | Vorgabe |
|---|---|
| Beim Start prüfen, danach in regelmäßigen Abständen | An, alle 6 Stunden |
| Automatisch im Hintergrund herunterladen | An |
| Beim Schließen der Anwendung installieren | An |
| Neuerungen nach einem Update anzeigen | An |
| „Jetzt suchen“ und „Zum Installieren neu starten“ | Immer angeboten |

Vor dem Installieren fährt der Bot sanft herunter: eine Blende, dann wird der
Wiedergabestand gesichert und beim nächsten Start fortgesetzt.

## Wo die Daten leben

| Was | Wo |
|---|---|
| `.env`, Einstellungen, Playlists, Sitzungen, Protokolle | `%APPDATA%\Interactive Music Player\` |
| Importe, Vorlade-Cache, Downloads | `%LOCALAPPDATA%\Interactive Music Player\` |
| Einstellungen der Anwendung | `%APPDATA%\Interactive Music Player\desktop.json` |
| Programm | `%LOCALAPPDATA%\Programs\interactive-music-player\` |

Der Bot startet mit dem ersten Ordner als Arbeitsverzeichnis: alles, was von
`process.cwd()` aus aufgelöst wird, findet dort `.env` und `data/`. Den zweiten
nennt ihm `IMP_HEAVY_DIR`, gelesen von
[`src/utils/dataDirs.js`](../../../src/utils/dataDirs.js). Beim ersten Start
übernimmt die 0.1.0 die Daten der 0.0.7 aus
`%LOCALAPPDATA%\com.wolfgangproxa.interactive-music-player\bot\`.

## Aus einem Klon gestartet

Außerhalb der Anwendung ändert sich nichts: `.env` und `data/` bleiben im
Wurzelverzeichnis des Repositorys, und der Bot aktualisiert sich mit ihm
(`git pull`, dann `npm install`).

## Bei Änderungen

- Einen Datenpfad von `process.cwd()` oder `dataDirs` aus auflösen, nie von
  `__dirname`: das wäre der Programmordner, der bei jedem Update ersetzt wird.
- Schwere Daten (Medien, Cache) laufen über `dataDirs.heavyDir()`, damit sie in
  `%LOCALAPPDATA%` landen und nicht im servergespeicherten Profil.
