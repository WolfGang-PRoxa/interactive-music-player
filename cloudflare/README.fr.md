[English](README.md)

# Service de compte et de synchronisation d'Interactive Music Player

Le service qui fait passer les playlists et les réglages d'un poste à l'autre : un Worker Cloudflare (`imp-sync`) sur `imp.romainpiau.dev`, avec un bucket R2 pour les contenus et une base D1 pour les comptes, les identités, les postes et la liste des éléments. Le côté bot est dans `src/sync/` (`client.js` pour les appels, `engine.js` pour le compte et la synchronisation, `items.js` pour ce qui est synchronisé), et celui du tableau de bord dans `src/web/public/js/syncAccount.js`.

## Fonctionnement

- **Connexion avec GitHub ou Google** : dans les paramètres du tableau de bord (maître seulement), le bot tire un nonce à usage unique et le tableau de bord ouvre `/v1/auth/login?provider=github|google&port=<port du tableau de bord>&nonce=…` dans le navigateur du système, qui renvoie vers la page d'autorisation du fournisseur. GitHub (OAuth App sans aucune permission) ou Google (portée `openid email`) revient sur `/v1/auth/callback/<fournisseur>` : le service lit l'identité du compte, révoque aussitôt l'accès obtenu, puis redirige vers le tableau de bord lui-même (`http://127.0.0.1:<port>/sync/callback`) avec un code à usage unique. Le bot l'échange (`POST /v1/auth/exchange`, avec le nonce) contre la clé du poste. Le service ne garde qu'une empreinte SHA-256 de cette clé ; le bot la garde dans `data/sync-account.json` (permissions `0600`).
- **Comptes** : un compte a une ou plusieurs identités, un compte GitHub (`github:<numéro>`) et un compte Google (`google:<identifiant>`), qui mènent chacune aux mêmes données. La première connexion crée le compte (identifiant aléatoire). Depuis un poste connecté, « Ajouter un compte Google » (ou GitHub) passe par la même connexion dans le navigateur, lancée par `POST /v1/auth/link` avec la clé du poste ; l'identité n'est rattachée qu'à l'échange du code par ce poste (de nouveau avec sa clé) : un lien de connexion intercepté ne permet pas d'ajouter le compte de quelqu'un d'autre. Si l'identité mène déjà à un autre compte, celui-ci est fondu dans le compte s'il ne contient aucune donnée (ses identités et ses postes passent au compte) ; sinon, la liaison est refusée. `DELETE /v1/identities/<id>` retire une identité, jamais la dernière.
- **Éléments** : `playlist:<id>` (une playlist), `playlists` (leur ordre), `tracks` (qualité, sonie et liens de remplacement par piste) et `guild:<id>` (réglages d'écoute d'un serveur Discord), sous forme de JSON. Le chemin d'un fichier importé voyage sous la forme `imp-file:uploads/<nom>` et revient dans le dossier des fichiers de l'autre poste ; le fichier lui-même ne voyage jamais. Chaque contenu est rangé dans R2 sous son empreinte SHA-256 (`c/<compte>/<empreinte>`), et D1 tient la liste (clé, empreinte, taille, version). Le bot lit la liste (`GET /v1/items`), compare chaque élément à l'empreinte sur laquelle les deux côtés étaient d'accord la dernière fois (`data/sync-state.json`), puis envoie ou récupère ce qui a changé.
- **Jamais d'écrasement par erreur** : un envoi (`PUT /v1/items`) ou une suppression donne l'empreinte dont le poste est parti (`base`). Si l'élément a changé sur le service entre-temps, la réponse est `409`, et le bot refait un tour avec la nouvelle version. Un élément modifié des deux côtés est fusionné : pour une playlist, la version du service gagne et celle du poste est gardée à côté, sous le nom « <nom> (other PC) ».
- **Nettoyage** : un contenu qui ne sert plus (élément supprimé ou remplacé) est effacé de R2 et de D1 après 30 jours (cron quotidien).
- **Pages publiques** : une page d'accueil (`/`, quand un navigateur demande du HTML ; sinon `/` répond comme `/v1/health`) et les règles de confidentialité (`/privacy`), en anglais, avec leur version française sous `/fr` et `/fr/privacy`. Les pages de connexion et les messages d'erreur sont en anglais ; le tableau de bord affiche son propre message, dans la langue de l'utilisateur, pour les erreurs qui portent un `code`.
- **Limites** : 50 Mo par compte par défaut (`DEFAULT_QUOTA`), 5 Mo par élément (`MAX_SIZE`) : le bot n'envoie que du JSON. Un compte peut être bloqué ou recevoir un autre quota (voir « Administration »).

## Déploiement

Prérequis : un compte Cloudflare où la zone `romainpiau.dev` est configurée, et Node.js 22.

1. Dépendances et connexion à Cloudflare :

   ```sh
   cd cloudflare
   npm ci
   npx wrangler login
   ```

2. Stockage :

   ```sh
   npx wrangler r2 bucket create imp-sync-data
   npx wrangler d1 create imp-sync
   ```

   Copier le `database_id` affiché par la seconde commande dans `wrangler.toml`.

3. Tables de la base : `npm run migrate` (applique `migrations/` à la base D1).

4. Secret de signature des connexions (une longue valeur aléatoire), puis mise en ligne :

   ```sh
   npx wrangler secret put STATE_SECRET
   npm run deploy
   ```

   Une valeur aléatoire : `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Le domaine `imp.romainpiau.dev` est créé avec la mise en ligne. Vérification : `https://imp.romainpiau.dev/v1/health` répond `{"service":"imp-sync",…,"ok":true,"providers":[]}`.

5. **Connexion avec GitHub** : créer une OAuth App (github.com › Settings › Developer settings › OAuth Apps › New OAuth App) :
   - Application name : `Interactive Music Player`
   - Homepage URL : `https://imp.romainpiau.dev`
   - Authorization callback URL : `https://imp.romainpiau.dev/v1/auth/callback/github`

   Puis générer un **client secret** et enregistrer les deux valeurs :

   ```sh
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   ```

6. **Connexion avec Google** : dans la [console Google Cloud](https://console.cloud.google.com/), créer un projet (par exemple `Interactive Music Player`), puis :
   - _Google Auth Platform › Branding_ : nom de l'application `Interactive Music Player`, adresse d'assistance, page d'accueil `https://imp.romainpiau.dev`, règles de confidentialité `https://imp.romainpiau.dev/privacy`, domaine autorisé `romainpiau.dev` ;
   - _Audience_ : type « Externe », puis **Publier l'application** (statut « En production ») pour que tout compte Google puisse se connecter. La portée `openid email` n'est pas sensible : aucune validation par Google n'est demandée ;
   - _Clients › Créer un client_ : type « Application Web », URI de redirection autorisé `https://imp.romainpiau.dev/v1/auth/callback/google`.

   Enregistrer l'identifiant et le code secret du client :

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

   Chaque fournisseur apparaît dans le tableau de bord dès que son identifiant et son secret sont enregistrés (`/v1/health` les liste dans `providers`) : aucune nouvelle mise en ligne n'est nécessaire.

## Administration

Avec le secret `ADMIN_TOKEN` (facultatif : sans lui, les routes d'administration sont fermées) :

```sh
npx wrangler secret put ADMIN_TOKEN
# Comptes (identifiant, identités), espace utilisé et nombre de postes
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://imp.romainpiau.dev/v1/admin/accounts
# Bloquer un compte (null le débloque)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"blocked":"Raison affichée dans le tableau de bord"}' https://imp.romainpiau.dev/v1/admin/accounts/<compte>
# Autre quota, en octets (null : retour au quota par défaut)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"quota":1073741824}' https://imp.romainpiau.dev/v1/admin/accounts/<compte>
```

## Développement

```sh
cd cloudflare
npm ci
npx wrangler d1 migrations apply imp-sync --local
npm run dev          # service local sur http://localhost:8787
npm run typecheck
npm test
```

Pour les essais en local, un fichier `.dev.vars` (jamais commité) donne les secrets et active la connexion d'essai (`TEST=1`) : les fournisseurs non configurés connectent alors directement un compte d'essai, sans passer par GitHub ni Google, et `/v1/test/login?id=<n>` renvoie la clé d'un poste d'essai. Ces deux raccourcis n'existent que là.

```ini
TEST=1
STATE_SECRET=une-valeur-locale
ADMIN_TOKEN=une-valeur-locale
```

Le bot parle à une autre adresse avec `IMP_SYNC_URL` dans son `.env` (par exemple `http://127.0.0.1:8787`).
