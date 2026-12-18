/**
 * stripTypes — Retire les annotations TypeScript d'un extrait de source.
 *
 * Certains tests évaluent un morceau du bot tel qu'il est écrit (une fonction
 * découpée dans le fichier, exécutée dans un bac à sable `vm`). Depuis que le
 * bot est en TypeScript, l'extrait doit d'abord redevenir du JavaScript :
 * le compilateur ne fait ici que retirer les types, sans rien réécrire d'autre.
 */
const ts = require('typescript');

function stripTypes(code) {
  return ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.Preserve, removeComments: false },
  }).outputText;
}

module.exports = { stripTypes };
