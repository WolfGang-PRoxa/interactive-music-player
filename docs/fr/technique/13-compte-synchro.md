# 13 — Compte et synchronisation

[← Sommaire](README.md)

Un compte facultatif, GitHub ou Google, retrouve les playlists et les réglages
sur chaque PC où le bot tourne. Il reconnaît aussi le propriétaire des
applications, seul à pouvoir cacher le bouton « Buy Me a Coffee ».

---

## Ce qui voyage

| Élément | Contenu | Reste sur le PC |
|---|---|---|
| `playlist:<id>` | Une playlist : nom, pistes, aiguillages | Les fichiers importés eux-mêmes |
| `playlists` | L'ordre des playlists | — |
| `tracks` | Qualité, sonie mesurée, liens de remplacement, par piste | — |
| `guild:<id>` | Réglages d'écoute d'un serveur (`SYNCED_GUILD_KEYS`) | Salon par défaut, droits, invités |

Le jeton du bot, le propriétaire, les sessions, les invités et les journaux ne
partent jamais. Un chemin rangé dans le dossier des fichiers voyage sous la
forme `imp-file:uploads/<nom>` et revient dans le dossier de l'autre PC : voir
[`items.js`](../../../src/sync/items.js). Une piste dont le fichier manque
s'affiche estompée, « fichier sur un autre PC ».

## La connexion

```
Paramètres ─► POST /api/sync/signin ─► nonce + adresse de connexion
Navigateur du système ─► imp.romainpiau.dev ─► GitHub ou Google
          ◄── http://127.0.0.1:<port>/sync/callback?code=&nonce=
Bot ─► POST /v1/auth/exchange ─► clé du poste (data/sync-account.json)
```

Le compte appartient à l'installation : les routes `/api/sync` portent la garde
`local` (voir [07 — Sécurité](07-securite.md)). `/sync/callback` est un chemin
public, comme le retour Discord, mais n'aboutit qu'avec le nonce que le bot
vient de tirer. La clé est gardée en clair, avec des droits restreints, comme le
jeton du tableau de bord : le bot n'a pas le chiffrement d'Electron.

## La synchronisation

[`engine.js`](../../../src/sync/engine.js) compare trois empreintes par élément
: celle du PC, celle du service, et la base de `data/sync-state.json`. Ce qui
n'a changé que d'un côté passe de l'autre. Ce qui a changé des deux côtés passe
par `resolveConflict` : pour une playlist, le service gagne et la version du PC
est gardée à côté, « <nom> (other PC) » ; une modification l'emporte sur une
suppression. Chaque envoi donne la base au service, qui répond `409` si
l'élément a bougé, et le tour suivant reprend.

Un tour part au démarrage, cinq secondes après une modification qui change
vraiment un élément, et toutes les cinq minutes. Hors ligne, le tour échoue sans
bruit et le suivant réessaie.

## Le bouton de don

[`support.js`](../../../src/utils/support.js) reprend le mécanisme de Lantern :
le choix vit dans `%APPDATA%\WolfGang-PRoxa\soutien.json`, commun aux
applications de l'auteur, et ne compte que si le compte connecté porte
l'identité `github:194086681`, vérifiée par le service. Dans IMP, le bouton
n'est caché que dans la vue du maître : les invités le voient toujours.

## Le service

Le Worker `imp-sync` vit dans `cloudflare/` (TypeScript, R2 et D1), avec son
propre README pour le déploiement, les secrets et l'essai local (`wrangler dev`
avec `TEST=1`). Le bot change d'adresse avec `IMP_SYNC_URL`.

## Pièges

- Une nouvelle clé synchronisée doit être acceptée des deux côtés :
  `itemKeyValid` dans `cloudflare/src/tools.ts` et `buildItems` dans
  `items.js`.
- Un réglage de serveur ajouté à `Database._defaults()` ne voyage que s'il entre
  dans `SYNCED_GUILD_KEYS`.
- `getSyncSource()` doit rester déterministe : un ordre de clés qui changerait
  d'un appel à l'autre ferait renvoyer les mêmes données à chaque tour.
