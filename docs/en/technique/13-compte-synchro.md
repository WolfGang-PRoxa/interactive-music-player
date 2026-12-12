# 13 — Account and sync

[← Contents](README.md)

An optional account, GitHub or Google, brings playlists and settings to every
PC the bot runs on. It also recognizes the owner of the apps, the only one who
can hide the "Buy Me a Coffee" button.

---

## What travels

| Item | Content | Stays on the PC |
|---|---|---|
| `playlist:<id>` | One playlist: name, tracks, transitions | The uploaded files themselves |
| `playlists` | The order of the playlists | — |
| `tracks` | Quality, measured loudness, replacement links, per track | — |
| `guild:<id>` | A server's listening settings (`SYNCED_GUILD_KEYS`) | Default channel, rights, guests |

The bot token, the owner, sessions, guests and logs never leave. A path inside
the files folder travels as `imp-file:uploads/<name>` and comes back in the
other PC's folder: see [`items.js`](../../../src/sync/items.js). A track whose
file is missing shows dimmed, "file on another PC".

## Signing in

```
Settings ─► POST /api/sync/signin ─► nonce + sign-in address
System browser ─► imp.romainpiau.dev ─► GitHub or Google
          ◄── http://127.0.0.1:<port>/sync/callback?code=&nonce=
Bot ─► POST /v1/auth/exchange ─► computer key (data/sync-account.json)
```

The account belongs to the installation: the `/api/sync` routes carry the
`local` guard (see [07 — Security](07-securite.md)). `/sync/callback` is a
public path, like the Discord return, but only succeeds with the nonce the bot
just drew. The key is kept in clear, with restricted permissions, like the
dashboard token: the bot does not have Electron's encryption.

## Syncing

[`engine.js`](../../../src/sync/engine.js) compares three fingerprints per item:
the PC's, the service's, and the base in `data/sync-state.json`. What changed on
one side only goes to the other. What changed on both goes through
`resolveConflict`: for a playlist, the service wins and the PC's version is kept
next to it, "<name> (other PC)"; a change beats a deletion. Every upload gives
the base to the service, which answers `409` if the item moved, and the next
round picks up.

A round runs at startup, five seconds after a change that really alters an
item, and every five minutes. Offline, the round fails quietly and the next one
tries again.

## The donation button

[`support.js`](../../../src/utils/support.js) follows Lantern's mechanism: the
choice lives in `%APPDATA%\WolfGang-PRoxa\soutien.json`, shared by the author's
apps, and only counts if the signed-in account carries the `github:194086681`
identity, checked by the service. In IMP, the button is hidden only in the
master's view: guests always see it.

## The service

The `imp-sync` Worker lives in `cloudflare/` (TypeScript, R2 and D1), with its
own README for deployment, secrets and local testing (`wrangler dev` with
`TEST=1`). The bot changes address with `IMP_SYNC_URL`.

## Pitfalls

- A new synced key must be accepted on both sides: `itemKeyValid` in
  `cloudflare/src/tools.ts` and `buildItems` in `items.js`.
- A server setting added to `Database._defaults()` only travels if it joins
  `SYNCED_GUILD_KEYS`.
- `getSyncSource()` must stay deterministic: a key order that changed from one
  call to the next would send the same data again on every round.
