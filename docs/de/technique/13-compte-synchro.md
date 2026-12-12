# 13 — Konto und Synchronisierung

[← Inhalt](README.md)

Ein optionales Konto, GitHub oder Google, bringt Playlists und Einstellungen auf
jeden PC, auf dem der Bot läuft. Es erkennt auch den Eigentümer der Apps, den
Einzigen, der die Schaltfläche „Buy Me a Coffee“ ausblenden kann.

---

## Was reist

| Element | Inhalt | Bleibt auf dem PC |
|---|---|---|
| `playlist:<id>` | Eine Playlist: Name, Titel, Weichen | Die importierten Dateien selbst |
| `playlists` | Die Reihenfolge der Playlists | — |
| `tracks` | Qualität, gemessene Lautheit, Ersatzlinks, pro Titel | — |
| `guild:<id>` | Hör-Einstellungen eines Servers (`SYNCED_GUILD_KEYS`) | Standardkanal, Rechte, Gäste |

Das Bot-Token, der Eigentümer, Sitzungen, Gäste und Protokolle verlassen den PC
nie. Ein Pfad im Dateiordner reist als `imp-file:uploads/<name>` und kommt im
Ordner des anderen PCs an: siehe [`items.js`](../../../src/sync/items.js). Ein
Titel, dessen Datei fehlt, wird abgeblendet angezeigt, „Datei auf einem anderen
PC“.

## Die Anmeldung

```
Einstellungen ─► POST /api/sync/signin ─► Nonce + Anmeldeadresse
System-Browser ─► imp.romainpiau.dev ─► GitHub oder Google
          ◄── http://127.0.0.1:<port>/sync/callback?code=&nonce=
Bot ─► POST /v1/auth/exchange ─► Geräteschlüssel (data/sync-account.json)
```

Das Konto gehört zur Installation: Die Routen `/api/sync` tragen den Wächter
`local` (siehe [07 — Sicherheit](07-securite.md)). `/sync/callback` ist ein
öffentlicher Pfad, wie die Discord-Rückkehr, gelingt aber nur mit der Nonce,
die der Bot gerade gezogen hat. Der Schlüssel wird im Klartext mit
eingeschränkten Rechten gespeichert, wie das Dashboard-Token: Der Bot hat die
Verschlüsselung von Electron nicht.

## Die Synchronisierung

[`engine.js`](../../../src/sync/engine.js) vergleicht drei Fingerabdrücke pro
Element: den des PCs, den des Dienstes und die Basis in `data/sync-state.json`.
Was sich nur auf einer Seite geändert hat, geht auf die andere. Was sich auf
beiden geändert hat, geht durch `resolveConflict`: Bei einer Playlist gewinnt
der Dienst, und die Version des PCs bleibt daneben erhalten, „<Name> (other
PC)“; eine Änderung schlägt eine Löschung. Jeder Upload gibt dem Dienst die
Basis, der mit `409` antwortet, wenn sich das Element bewegt hat, und die
nächste Runde übernimmt.

Eine Runde läuft beim Start, fünf Sekunden nach einer Änderung, die ein Element
wirklich verändert, und alle fünf Minuten. Offline scheitert die Runde leise,
und die nächste versucht es erneut.

## Die Spenden-Schaltfläche

[`support.js`](../../../src/utils/support.js) folgt dem Mechanismus von Lantern:
Die Wahl liegt in `%APPDATA%\WolfGang-PRoxa\soutien.json`, gemeinsam für die
Apps des Autors, und zählt nur, wenn das angemeldete Konto die Identität
`github:194086681` trägt, vom Dienst geprüft. In IMP wird die Schaltfläche nur
in der Ansicht des Masters ausgeblendet: Gäste sehen sie immer.

## Der Dienst

Der Worker `imp-sync` liegt in `cloudflare/` (TypeScript, R2 und D1), mit einer
eigenen README für Bereitstellung, Geheimnisse und lokale Tests (`wrangler dev`
mit `TEST=1`). Der Bot wechselt die Adresse mit `IMP_SYNC_URL`.

## Fallstricke

- Ein neuer synchronisierter Schlüssel muss auf beiden Seiten akzeptiert werden:
  `itemKeyValid` in `cloudflare/src/tools.ts` und `buildItems` in `items.js`.
- Eine Server-Einstellung, die zu `Database._defaults()` hinzukommt, reist nur,
  wenn sie in `SYNCED_GUILD_KEYS` aufgenommen wird.
- `getSyncSource()` muss deterministisch bleiben: Eine Schlüsselreihenfolge, die
  sich von Aufruf zu Aufruf ändert, würde in jeder Runde dieselben Daten erneut
  senden.
