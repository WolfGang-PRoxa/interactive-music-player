/**
 * clientModule — Un module du tableau de bord, isolé du reste pour un test.
 *
 * Les modules de src/web/client/ s'importent les uns les autres, et la page
 * les reçoit regroupés en un seul fichier. Un test, lui, n'en exécute qu'un,
 * dans un bac à sable `vm` où les autres sont des doubles.
 *
 * Le module est donc compilé seul, et tout ce qu'il échange avec les autres
 * passe par un objet unique du bac à sable, `window.MusicPlayer` :
 *
 *  - ce qu'il importe s'y lit : le test y pose ses doubles, avant ou après.
 *    Une fonction qui manque ne fait rien ;
 *  - ce qu'il exporte s'y dépose, et il s'y relit lui-même : un test peut
 *    remplacer une fonction du module pour isoler celle qu'il examine ;
 *  - `store` et `controls` SONT cet objet : `store.state` y est `state`.
 *
 * `CustomSelect` et `TooltipSystem` restent des noms globaux, et `byId` vaut
 * `document.getElementById`. Cet objet n'existe que dans les tests.
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const CLIENT = path.join(__dirname, '..', '..', 'src', 'web', 'client');

/** Le source TypeScript, tel qu'il est écrit. */
const clientText = (name) => fs.readFileSync(path.join(CLIENT, `${name}.ts`), 'utf8');

/** Les noms que les tests posent au sommet du bac à sable, et non sur l'objet. */
const GLOBALS = new Set(['CustomSelect', 'TooltipSystem']);

/** Les deux objets partagés se confondent avec celui du bac à sable. */
const SHARED = new Set(['store', 'controls']);

const has = (node, kind) => (node.modifiers || []).some((modifier) => modifier.kind === kind);
const isExported = (node) => ts.canHaveModifiers(node) && has(node, ts.SyntaxKind.ExportKeyword);

/** `export { render as refreshAccount }` : le nom du dehors, et celui du dedans. */
const renamedExports = (text) =>
  [...text.matchAll(/^export \{([^}]+)\};/gm)].flatMap(([, names]) =>
    names.split(',').map((part) => {
      const [inner, outer = inner] = part.trim().split(' as ');
      return [outer, inner];
    }),
  );

/** Les fonctions qu'un module exporte. */
const exportedFunctions = (text) =>
  [...text.matchAll(/^export (?:async )?function (\w+)/gm)].map(([, name]) => name).filter((name) => name !== 'start');

/** Le fichier seul, avec ses noms résolus : un paramètre `t` ne se confond pas avec le `t` importé. */
function parse(name) {
  const file = `${name}.ts`;
  const source = ts.createSourceFile(file, clientText(name), ts.ScriptTarget.ES2022, true);
  const host = {
    ...ts.createCompilerHost({}),
    getSourceFile: (asked) => (asked === file ? source : undefined),
    fileExists: (asked) => asked === file,
    readFile: () => undefined,
  };
  const options = { noLib: true, noResolve: true, types: [], target: ts.ScriptTarget.ES2022 };
  return { source, checker: ts.createProgram([file], options, host).getTypeChecker() };
}

const cache = new Map();

/**
 * Le module en JavaScript, sans types ni import, le reste du texte à
 * l'identique : de quoi en découper une fonction, ou y chercher un passage.
 */
function clientSource(name) {
  if (cache.has(name)) return cache.get(name);
  const { source, checker } = parse(name);
  const text = source.text;
  const edits = [];
  const cut = (from, to, put = '') => {
    edits.push({ from, to, put });
  };
  // Un import part seul : le commentaire qui le précède est celui du fichier.
  const cutStatement = (node) => cut(ts.isImportDeclaration(node) ? node.getStart() : node.getFullStart(), node.end);

  /** Le nom à lire sur l'objet partagé, ou `null` si l'identifiant est propre au module. */
  const shared = (identifier) => {
    const symbol = ts.isShorthandPropertyAssignment(identifier.parent)
      ? checker.getShorthandAssignmentValueSymbol(identifier.parent)
      : checker.getSymbolAtLocation(identifier);
    const declaration = symbol?.declarations?.[0];
    if (!declaration) return null;
    if (ts.isImportSpecifier(declaration)) {
      const imported = (declaration.propertyName || declaration.name).text;
      if (imported === 'byId') return 'document.getElementById';
      if (SHARED.has(imported)) return 'MusicPlayer';
      return GLOBALS.has(imported) ? imported : `MusicPlayer.${imported}`;
    }
    const statement = ts.isVariableDeclaration(declaration) ? declaration.parent.parent : declaration;
    if (statement.parent !== source || !isExported(statement) || GLOBALS.has(identifier.text)) return null;
    return identifier.text === 'start' ? null : `MusicPlayer.${identifier.text}`;
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
      return cutStatement(node);
    if (ts.isExportDeclaration(node)) return cutStatement(node);
    if (ts.isFunctionLike(node) && !node.body && !ts.isTypeNode(node)) return cutStatement(node);
    if (ts.isPropertyDeclaration(node) && !node.initializer) return cutStatement(node);

    for (const modifier of node.modifiers || []) {
      const erased = [ts.SyntaxKind.ExportKeyword, ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ReadonlyKeyword];
      if (erased.includes(modifier.kind)) cut(modifier.getStart(), modifier.end + 1);
    }
    if (ts.isVariableStatement(node) && isExported(node)) {
      const names = node.declarationList.declarations.map((declaration) => declaration.name.text);
      cut(node.end, node.end, names.map((found) => ` MusicPlayer.${found} = ${found};`).join(''));
    }

    // `(e.target as Node).closest` redevient `e.target.closest`.
    if (ts.isParenthesizedExpression(node) && ts.isAsExpression(node.expression)) {
      const inner = node.expression.expression;
      if (ts.isPropertyAccessExpression(inner) || ts.isIdentifier(inner)) {
        cut(node.getStart(), node.getStart() + 1);
        cut(node.end - 1, node.end);
      }
    }
    if (ts.isAsExpression(node)) {
      cut(node.expression.end, node.end);
      return visit(node.expression);
    }
    if (ts.isNonNullExpression(node)) cut(node.end - 1, node.end);
    for (const list of [node.typeArguments, node.typeParameters]) if (list) cut(list.pos - 1, list.end + 1);

    if (node.type) {
      const before = ts.isFunctionLike(node)
        ? node.getChildren().find((child) => child.kind === ts.SyntaxKind.CloseParenToken)
        : node.name;
      cut(before.end, node.type.end);
    } else if (ts.isParameter(node) && node.questionToken) cut(node.name.end, node.questionToken.end);

    if (ts.isIdentifier(node)) {
      const declares = node.parent.name === node && !ts.isShorthandPropertyAssignment(node.parent);
      const seen = declares ? null : shared(node);
      if (seen && seen !== node.text)
        cut(node.getStart(), node.end, ts.isShorthandPropertyAssignment(node.parent) ? `${node.text}: ${seen}` : seen);
      return undefined;
    }
    ts.forEachChild(node, (child) => {
      if (!ts.isTypeNode(child) || ts.isExpressionWithTypeArguments(child)) visit(child);
    });
    return undefined;
  };
  source.statements.forEach(visit);

  let code = text;
  edits.sort((a, b) => b.from - a.from || b.to - a.to);
  for (const { from, to, put } of edits) code = code.slice(0, from) + put + code.slice(to);
  cache.set(name, code);
  return code;
}

/** `fullscreenElement` de dom.ts, en une expression. */
const fullscreenReader = () => {
  const code = clientSource('dom');
  const from = code.indexOf('function fullscreenElement(');
  return `(${code.slice(from, code.indexOf('\n}', from) + 2)})`;
};

/**
 * Le module entier, prêt pour `vm.runInContext` : ses exports déposés, puis branché sur la page.
 *
 * `reveal` dépose en plus des fonctions qu'il garde pour lui, pour un test qui
 * en éprouve une seule.
 */
function clientScript(name, { reveal = [] } = {}) {
  const text = clientText(name);
  const own = [...exportedFunctions(text), ...[...text.matchAll(/^export class (\w+)/gm)].map(([, found]) => found)];

  // Une fonction importée dont le test n'a pas posé de double ne fait rien.
  const silent = [];
  const values = [];
  const classes = [];
  for (const [, names, from] of text.matchAll(/^import \{([^}]+)\} from '\.\/(\w+)';/gm)) {
    const source = clientText(from);
    const functions = new Set([...exportedFunctions(source), ...renamedExports(source).map(([outer]) => outer)]);
    for (const part of names.split(',')) {
      const imported = part.trim().split(' as ')[0];
      if (imported === 'byId') continue;
      if (GLOBALS.has(imported)) classes.push(imported);
      else if (functions.has(imported)) silent.push(imported);
      else if (imported === 'dashboardSettings') values.push(imported);
    }
  }
  const missing = (names, double) =>
    names.map((found) => `if (!('${found}' in MusicPlayer)) MusicPlayer.${found} = ${double};`).join(' ');

  return [
    '(() => { const MusicPlayer = (window.MusicPlayer = window.MusicPlayer || {});',
    // Le plein écran se lit sur la page elle-même : sa vraie lecture, non un double.
    silent.includes('fullscreenElement') ? `MusicPlayer.fullscreenElement = ${fullscreenReader()};` : '',
    missing(silent, '() => undefined'),
    ...classes.map(
      (found) =>
        `if (typeof ${found} === 'undefined') globalThis.${found} = window.${found} || new Proxy({}, { get: () => () => undefined });`,
    ),
    missing(values, '{}'),
    // Les fonctions existent dès l'entrée : le module peut se relire en s'évaluant.
    ...exportedFunctions(text).map((found) => `MusicPlayer.${found} = ${found};`),
    clientSource(name),
    ...own
      .filter((found) => !exportedFunctions(text).includes(found))
      .map((found) => `${GLOBALS.has(found) ? 'globalThis' : 'MusicPlayer'}.${found} = ${found};`),
    ...renamedExports(text).map(([outer, inner]) => `MusicPlayer.${outer} = ${inner};`),
    ...reveal.map((found) => `MusicPlayer.${found} = ${found};`),
    /^export (async )?function start\(/m.test(text) ? 'start();' : '',
    '})();',
  ].join('\n');
}

/** Les modules que la page reçoit, depuis ses deux points d'entrée. */
const shipped = new Set();
const follow = (name) => {
  if (shipped.has(name)) return;
  shipped.add(name);
  for (const [, from] of clientText(name).matchAll(/^import (?!type )[^;]*?'\.\/(\w+)';/gm)) follow(from);
};

/**
 * La page charge-t-elle ce module, et le met-elle en route ?
 *
 * Un module que personne n'importe n'est pas dans le fichier livré, et un
 * `start()` que boot.ts oublie d'appeler ne branche rien : aucun des deux ne
 * lève d'erreur.
 */
function loadedByPage(name) {
  if (!shipped.size) ['head', 'main'].forEach(follow);
  if (!shipped.has(name)) return false;
  if (!/^export (async )?function start\(/m.test(clientText(name))) return true;
  return ['head', 'boot'].some((entry) => {
    const alias = new RegExp(`import \\{[^}]*\\bstart as (\\w+)[^}]*\\} from '\\./${name}';`).exec(clientText(entry));
    return Boolean(alias) && new RegExp(`^(void )?${alias[1]}\\(\\);`, 'm').test(clientText(entry));
  });
}

module.exports = { clientText, clientSource, clientScript, loadedByPage };
