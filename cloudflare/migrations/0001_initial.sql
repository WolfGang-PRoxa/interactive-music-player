-- Compte et synchronisation d'Interactive Music Player

-- Un compte du service (identifiant aléatoire) ; on y mène par une ou plusieurs identités (table identities)
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,                  -- nom de la première identité (login GitHub ou adresse Google), pour l'affichage
  created TEXT NOT NULL,
  seen TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,  -- compteur des changements du compte
  quota INTEGER,                       -- octets ; null : DEFAULT_QUOTA
  blocked TEXT                         -- raison du blocage, ou null
);

-- Un compte, plusieurs méthodes de connexion : un compte GitHub et un compte Google peuvent mener au même compte
CREATE TABLE identities (
  id TEXT PRIMARY KEY,                 -- « github:<numéro> » ou « google:<sub> » (ne changent jamais)
  account TEXT NOT NULL,
  name TEXT NOT NULL,                  -- login GitHub ou adresse Google, pour l'affichage
  created TEXT NOT NULL,
  seen TEXT NOT NULL
);
CREATE INDEX identities_account ON identities (account);

-- Postes connectés : la clé remise au poste n'est gardée que sous forme d'empreinte SHA-256
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created TEXT NOT NULL,
  seen TEXT NOT NULL
);
CREATE INDEX devices_account ON devices (account);

-- Codes de connexion à usage unique (5 minutes) : échangés par IMP contre la clé du poste. Pour une liaison
-- (« Link a GitHub/Google account »), token et device sont vides et l'identité n'est rattachée au compte qu'à
-- l'échange du code, par le poste déjà connecté.
CREATE TABLE sign_ins (
  code TEXT PRIMARY KEY,               -- empreinte du code
  nonce TEXT NOT NULL,
  token TEXT NOT NULL,
  account TEXT NOT NULL,
  device TEXT NOT NULL,
  expire TEXT NOT NULL,
  identity TEXT,
  identity_name TEXT
);

-- Éléments synchronisés : « playlists », « tracks », « playlist:<id> », « guild:<id> »
CREATE TABLE items (
  account TEXT NOT NULL,
  key TEXT NOT NULL,
  hash TEXT NOT NULL,                  -- SHA-256 du JSON de l'élément
  size INTEGER NOT NULL,
  version INTEGER NOT NULL,
  modified TEXT NOT NULL,
  device TEXT,
  PRIMARY KEY (account, key)
);

-- Contenus rangés dans R2 (c/<compte>/<empreinte>) ; orphan : date depuis laquelle plus aucun élément ne s'en sert
CREATE TABLE contents (
  account TEXT NOT NULL,
  hash TEXT NOT NULL,
  size INTEGER NOT NULL,
  orphan TEXT,
  PRIMARY KEY (account, hash)
);
CREATE INDEX contents_orphans ON contents (orphan);
