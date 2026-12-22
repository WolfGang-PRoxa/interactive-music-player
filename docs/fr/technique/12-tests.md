# 12 — Tests

[← Sommaire](README.md)

Plus de quatre-vingts suites vivent dans [`tests/`](../../../tests/), toutes lancées par
`npm test`. Elles ne suivent aucun cadre de test : ce sont des scripts Node
ordinaires, qui s'exécutent et rendent un code de sortie.

---

## Le parti pris

**Aucun cadre de test.** Ni Jest, ni Mocha, ni `node:test`. Chaque suite
est un fichier qui compte ses succès et ses échecs, les imprime, puis sort en
`0` ou en `1` :

```js
let failed = 0;
let passed = 0;
const check = (label, ok, detail = '') => {
    if (ok) { passed++; }
    else { failed++; console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};

// …

console.log(`=== ${passed} passed, ${failed} failed ===`);
process.exit(failed === 0 ? 0 : 1);
```

C'est un choix de simplicité : rien à installer, rien à configurer, et une suite
se lance seule. Les suites frontend chargent un module du tableau de bord,
l'évaluent dans un contexte préparé à la main, et regardent ce qu'il pose.
[`tests/support/clientModule.js`](../../../tests/support/clientModule.js) en
retire les types et les imports : ce que le module demande aux autres se lit sur
un objet que la suite remplit de doublures.

**Les suites restent en JavaScript.** `npm test` les lance à travers tsx
(`node --import tsx tests/<nom>.js`), ce qui leur permet de `require()` les
modules TypeScript du bot ; un module qui exporte une valeur unique
(`export default`) se lit par `.default`. Une suite qui évalue un extrait de
source TypeScript dans un contexte `vm` le passe d'abord par
`tests/support/stripTypes.js`.

**Une suite raconte pourquoi elle existe.** L'en-tête de chaque fichier décrit
le défaut qu'elle attrape, et ce que ce défaut a coûté. C'est la partie qui
mérite d'être lue en premier quand une suite tombe : elle dit souvent
directement ce qui vient d'être cassé.

---

## Les trois familles

| Famille | Ce qui est éprouvé | Exemples |
|---|---|---|
| **Unitaires** | Une fonction, sans rien autour | `loudness`, `downloadFormats`, `historyOrder`, `rangeStream` |
| **Comportementales** | Un module côté serveur, avec des doublures | `channelQueue`, `transitions`, `pilotElection`, `shareGrant` |
| **Frontend** | Un module de `src/web/client/`, évalué dans un contexte factice | `speedPadPointer`, `toastSwipe`, `scrollFade`, `themeBlend` |

À quoi s'ajoutent deux suites qui ne portent pas sur le code applicatif :
`docsIntegrity` et `docsLanguages`, décrites plus bas.

---

## Le test de fumée

[`tests/smoke.js`](../../../tests/smoke.js) est le seul à démarrer le bot pour
de vrai. Il procède en deux étages, du moins cher au plus cher :

1. **Chargement** — chaque module de `src/` est requis. Attrape les `require()`
   cassés, les exports disparus et les erreurs de syntaxe. Les deux points
   d'entrée (`src/index.ts`, `src/deploy-commands.ts`) sont exclus : les charger
   démarrerait le bot.
2. **Intégration** — le bot est démarré, puis interrogé en HTTP et en WebSocket.
   Attrape ce que le chargement ne voit pas : un champ du protocole renommé d'un
   seul côté, une route qui ne répond plus.

Il porte une liste `STATE_FIELDS` des champs de premier niveau du message
`state`. **Elle est à mettre à jour sciemment** lorsqu'un champ du protocole est
renommé — c'est précisément le genre d'oubli que ce test existe pour attraper,
un renommage fait d'un seul côté ne produisant aucune erreur, juste un affichage
vide.

> Le test de fumée a besoin du port du tableau de bord. Si le bot tourne déjà
> sur la machine, son étage d'intégration échoue sur un port occupé : ce n'est
> pas une régression, c'est l'environnement. Éteindre l'instance en cours avant
> de le lancer.

---

## Les deux suites de documentation

Elles gardent ce corpus-ci, et méritent d'être connues avant d'y toucher.

[`docsIntegrity.js`](../../../tests/docsIntegrity.js) vérifie trois choses qu'on
casse en silence et qu'aucune relecture de traduction ne montre :

- **Les ancres.** Un lien vers `05-tableau-de-bord.md#robustesse` désigne un
  titre. Traduire le titre sans traduire l'ancre, ou l'inverse, donne un lien
  qui ne mène nulle part — dans cette langue-là seulement. Le calcul de l'ancre
  reprend celui de `client/docs.ts`, qui suit la convention de GitHub.
- **La charpente.** Une traduction doit avoir **autant de titres, de blocs de
  code et de lignes de tableau** que son original français. Un écart signale une
  section oubliée ou un tableau tronqué, ce qu'un fichier de 15 Ko ne montre
  pas.
- **Les liens vers le code.** Ils traversent `docs/<langue>/technique/` pour
  remonter à `src/`. Déplacer la documentation d'un niveau les casse tous à la
  fois, sans que rien ne le signale : ce sont des liens de dépôt, que le lecteur
  du tableau de bord n'ouvre même pas.

[`docsLanguages.js`](../../../tests/docsLanguages.js) monte le vrai routeur
d'API sur un port éphémère et vérifie le service : l'inventaire part de
`docs/<langue>/` et jamais de `docs/`, les identifiants ne portent pas la
langue, et rien de ce qui vient du client n'est assemblé en chemin.

**Conséquence pratique.** Toute modification de la documentation française doit
être répercutée dans les trois traductions avec la **même charpente** : même
nombre de titres, de blocs de code et de lignes de tableau. Ajouter une ligne à
un tableau français sans l'ajouter aux trois autres fait tomber `docsIntegrity`.

---

## Lancer les tests

| Commande | Effet |
|---|---|
| `npm test` | Toutes les suites, à la file. S'arrête à la première qui échoue. |
| `npm run smoke` | Le seul test de fumée |
| `npm run test:<nom>` | Une suite précise — un script par suite dans `package.json` |

L'enchaînement de `npm test` se fait par `&&` : la première suite qui sort en
`1` interrompt le reste. C'est voulu — une régression transversale ferait tomber
trente suites, et lire la première est plus utile que de faire défiler les
autres.

---

## La mise en page

`npm run test:layout` est à part : il lui faut un vrai navigateur (Chrome, Edge
ou un Chromium), piloté par `playwright-core`, seule dépendance de test. Il
démarre le bot sans Discord et ouvre le tableau de bord, les paramètres, le
partage, la documentation et le journal des modifications à six largeurs, de 390
à 2560 px. Rien ne doit déborder, aucun bouton sortir de l'écran, aucun contenu
être coupé, et la largeur doit servir. `-- --captures <dossier>` garde les
images. Il a son propre job d'intégration continue.

---

## Écrire une suite

1. Créer `tests/<nom>.js`.
2. En tête, décrire **le défaut que la suite attrape** et ce qu'il a coûté. Pas
   ce que fait le code : ce qui se cassait sans elle.
3. Reprendre le compteur `check()` ci-dessus, et sortir en `process.exit(failed === 0 ? 0 : 1)`.
4. Ajouter `"test:<nom>": "node --import tsx tests/<nom>.js"` dans `package.json`, **et**
   l'insérer dans la chaîne du script `test`. Les deux : le script individuel
   sert au développement, la chaîne à la vérification d'ensemble.

Une suite qui a besoin du serveur monte le vrai routeur sur un port éphémère
(`server.listen(0, '127.0.0.1')`) avec un `webServer` factice, comme le fait
`docsLanguages`. Démarrer le bot entier n'est nécessaire qu'au test de fumée.
