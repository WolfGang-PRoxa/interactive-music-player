[Français](README.fr.md)

# Interactive Music Player account and sync service

The service that carries playlists and settings from one computer to another: a Cloudflare Worker (`imp-sync`) on `imp.romainpiau.dev`, with an R2 bucket for contents and a D1 database for accounts, identities, computers and the item list. The bot's side is in `src/sync/` (`client.js` for the calls, `engine.js` for the account and the sync, `items.js` for what is synced) and the dashboard's in `src/web/public/js/syncAccount.js`.

## How it works

- **Sign-in with GitHub or Google**: in the dashboard's settings (master only), the bot draws a one-time nonce and the dashboard opens `/v1/auth/login?provider=github|google&port=<dashboard port>&nonce=…` in the system browser, which redirects to the provider’s authorization page. GitHub (OAuth App without any permission) or Google (`openid email` scope) comes back to `/v1/auth/callback/<provider>`: the service reads the account identity, revokes the access it got at once, then redirects to the dashboard itself (`http://127.0.0.1:<port>/sync/callback`) with a one-time code. The bot exchanges it (`POST /v1/auth/exchange`, with the nonce) for the computer’s key. The service only keeps a SHA-256 fingerprint of that key; the bot keeps it in `data/sync-account.json` (`0600` permissions).
- **Accounts**: an account has one or more identities, a GitHub account (`github:<number>`) and a Google account (`google:<id>`), each leading to the same data. The first sign-in creates the account (random id). From a connected computer, “Add a Google account” (or GitHub) runs the same browser sign-in, started by `POST /v1/auth/link` with the computer’s key; the identity is attached only when that computer exchanges the code (with its key again), so a leaked sign-in link cannot attach someone else’s account. If the identity already leads to another account, that account is merged in when it holds no data (its identities and computers move over), otherwise the link is refused. `DELETE /v1/identities/<id>` removes an identity, never the last one.
- **Items**: `playlist:<id>` (one playlist), `playlists` (their order), `tracks` (per-track quality, loudness and replacement links) and `guild:<id>` (a Discord server's listening settings), as JSON. A path to an uploaded file travels as `imp-file:uploads/<name>` and comes back in the other computer's files folder; the file itself never travels. Each content is stored in R2 under its SHA-256 fingerprint (`c/<account>/<fingerprint>`), and D1 keeps the list (key, fingerprint, size, version). The bot reads the list (`GET /v1/items`), compares each item with the fingerprint both sides last agreed on (`data/sync-state.json`), then uploads or downloads what changed.
- **Never overwritten by mistake**: an upload (`PUT /v1/items`) or a deletion gives the fingerprint the computer started from (`base`). If the item changed on the service meanwhile, the answer is `409`, and the bot syncs again with the new version. An item changed on both sides is merged: for a playlist, the service's version wins and this computer's is kept next to it as “<name> (other PC)”.
- **Cleanup**: a content no longer used (item deleted or replaced) is erased from R2 and D1 after 30 days (daily cron).
- **Public pages**: a home page (`/`, when a browser asks for HTML; otherwise `/` answers like `/v1/health`) and the privacy policy (`/privacy`), in English, with their French versions at `/fr` and `/fr/privacy`. Sign-in pages and error messages are in English; the dashboard shows its own message, in the user's language, for errors that carry a `code`.
- **Limits**: 50 MB per account by default (`DEFAULT_QUOTA`), 5 MB per item (`MAX_SIZE`): the bot only sends JSON. An account can be blocked or given another quota (see “Administration”).

## Deployment

Requirements: a Cloudflare account where the `romainpiau.dev` zone is set up, and Node.js 22.

1. Dependencies and Cloudflare sign-in:

   ```sh
   cd cloudflare
   npm ci
   npx wrangler login
   ```

2. Storage:

   ```sh
   npx wrangler r2 bucket create imp-sync-data
   npx wrangler d1 create imp-sync
   ```

   Copy the `database_id` shown by the second command into `wrangler.toml`.

3. Database tables: `npm run migrate` (applies `migrations/` to the D1 database).

4. Sign-in signing secret (a long random value), then deploy:

   ```sh
   npx wrangler secret put STATE_SECRET
   npm run deploy
   ```

   A random value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. The `imp.romainpiau.dev` domain is created by the deployment. Check: `https://imp.romainpiau.dev/v1/health` answers `{"service":"imp-sync",…,"ok":true,"providers":[]}`.

5. **Sign-in with GitHub**: create an OAuth App (github.com › Settings › Developer settings › OAuth Apps › New OAuth App):
   - Application name: `Interactive Music Player`
   - Homepage URL: `https://imp.romainpiau.dev`
   - Authorization callback URL: `https://imp.romainpiau.dev/v1/auth/callback/github`

   Then generate a **client secret** and save both values:

   ```sh
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   ```

6. **Sign-in with Google**: in the [Google Cloud console](https://console.cloud.google.com/), create a project (for example `Interactive Music Player`), then:
   - _Google Auth Platform › Branding_: app name `Interactive Music Player`, support email, home page `https://imp.romainpiau.dev`, privacy policy `https://imp.romainpiau.dev/privacy`, authorized domain `romainpiau.dev`;
   - _Audience_: “External” type, then **Publish app** (“In production” status) so that any Google account can sign in. The `openid email` scope is not sensitive: no verification by Google is required;
   - _Clients › Create client_: “Web application” type, authorized redirect URI `https://imp.romainpiau.dev/v1/auth/callback/google`.

   Save the client ID and secret:

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

   Each provider shows up in the dashboard as soon as its ID and secret are saved (`/v1/health` lists them in `providers`): no new deployment is needed.

## Administration

With the `ADMIN_TOKEN` secret (optional: without it, the administration routes are closed):

```sh
npx wrangler secret put ADMIN_TOKEN
# Accounts (id, identities), used space and number of computers
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://imp.romainpiau.dev/v1/admin/accounts
# Block an account (null unblocks it)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"blocked":"Reason shown in the dashboard"}' https://imp.romainpiau.dev/v1/admin/accounts/<account>
# Another quota, in bytes (null: back to the default quota)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"quota":1073741824}' https://imp.romainpiau.dev/v1/admin/accounts/<account>
```

## Development

```sh
cd cloudflare
npm ci
npx wrangler d1 migrations apply imp-sync --local
npm run dev          # local service on http://localhost:8787
npm run typecheck
npm test
```

For local tests, a `.dev.vars` file (never committed) gives the secrets and turns on test sign-in (`TEST=1`): providers that are not configured then sign in a test account directly, without GitHub or Google, and `/v1/test/login?id=<n>` returns a test computer’s key. Both shortcuts exist only there.

```ini
TEST=1
STATE_SECRET=a-local-value
ADMIN_TOKEN=a-local-value
```

The bot talks to another address with `IMP_SYNC_URL` in its `.env` (for example `http://127.0.0.1:8787`).
