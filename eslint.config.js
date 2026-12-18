const js = require('@eslint/js');
const globals = require('globals');
const tseslint = require('typescript-eslint');

/** Les règles « house » sur les variables inutilisées, communes au JS et au TS. */
const unusedVars = { caughtErrors: 'none', ignoreRestSiblings: true, destructuredArrayIgnorePattern: '^_' };

module.exports = [
  {
    ignores: [
      'node_modules/',
      'dist/',
      'out/',
      'release/',
      'data/',
      'versions/',
      'desktop/node_modules/',
      'desktop/out/',
      'desktop/dist/',
      'desktop/.bot/',
      'desktop/.staging/',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      // `catch (e) {}` is the house idiom for "a failure here changes
      // nothing": the binding and the empty block are both deliberate. So are
      // `[_, value]` and `{ dropped, ...rest }`, which name what they skip.
      'no-unused-vars': ['error', unusedVars],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  // Le bot, en TypeScript. La coquille (desktop/) et le service de compte
  // (cloudflare/) ont leur propre vérification de types.
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: ['src/**/*.ts'] })),
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { ...unusedVars, argsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Un `require` dans une fonction charge un module à la demande (jsdom,
      // discord-player) ou rompt un cycle ; dans src/index, il garde l'ordre
      // de chargement. Il reste, typé par `typeof import(...)`.
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['src/web/public/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.browser,
        // Classic scripts share one global scope: these are declared at the
        // top level of one file of the dashboard and used by the others (see
        // the <script> order in index.html).
        CustomSelect: 'readonly',
        TooltipSystem: 'readonly',
        loadLocale: 'readonly',
      },
    },
    rules: {
      // A top-level declaration in a classic script is a global that another
      // script or the page may use: only locals are checked.
      'no-unused-vars': [
        'error',
        { vars: 'local', caughtErrors: 'none', ignoreRestSiblings: true, destructuredArrayIgnorePattern: '^_' },
      ],
      // The shared globals above are declared by the very files that define
      // them: that declaration is not a redeclaration.
      'no-redeclare': ['error', { builtinGlobals: false }],
    },
  },
  {
    files: ['tools/oauth-relay/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.serviceworker },
    },
  },
];
