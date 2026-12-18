/**
 * Un double de module, à poser dans `require.cache`, que chargent aussi bien
 * un `require` (fichier JavaScript) qu'un `import` compilé (fichier
 * TypeScript) : ses champs nommés, et lui-même comme export par défaut.
 *
 * Le bot passe en TypeScript un fichier à la fois : un module à export par
 * défaut (logger, Database…) est lu `require(…).default` par le JavaScript, et
 * `import x from` par le TypeScript, que tsx compile en `require(…).default`
 * dès que le module se déclare ES (`__esModule`).
 *
 * @template {object} T
 * @param {T} exports
 * @returns {T}
 */
function moduleDouble(exports) {
  Object.defineProperty(exports, '__esModule', { value: true, configurable: true });
  Object.defineProperty(exports, 'default', { value: exports, configurable: true, writable: true });
  return exports;
}

module.exports = { moduleDouble };
