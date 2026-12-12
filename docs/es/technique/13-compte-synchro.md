# 13 — Cuenta y sincronización

[← Índice](README.md)

Una cuenta opcional, de GitHub o de Google, lleva las listas y los ajustes a
cada PC donde corre el bot. También reconoce al propietario de las
aplicaciones, el único que puede ocultar el botón «Buy Me a Coffee».

---

## Lo que viaja

| Elemento | Contenido | Se queda en el PC |
|---|---|---|
| `playlist:<id>` | Una lista: nombre, pistas, desvíos | Los archivos importados en sí |
| `playlists` | El orden de las listas | — |
| `tracks` | Calidad, sonoridad medida, enlaces de sustitución, por pista | — |
| `guild:<id>` | Ajustes de escucha de un servidor (`SYNCED_GUILD_KEYS`) | Canal por defecto, permisos, invitados |

El token del bot, el propietario, las sesiones, los invitados y los registros
nunca salen. Una ruta dentro de la carpeta de archivos viaja como
`imp-file:uploads/<nombre>` y vuelve en la carpeta del otro PC: ver
[`items.js`](../../../src/sync/items.js). Una pista cuyo archivo falta se
muestra atenuada, «archivo en otro PC».

## El inicio de sesión

```
Ajustes ─► POST /api/sync/signin ─► nonce + dirección de inicio de sesión
Navegador del sistema ─► imp.romainpiau.dev ─► GitHub o Google
          ◄── http://127.0.0.1:<port>/sync/callback?code=&nonce=
Bot ─► POST /v1/auth/exchange ─► clave del equipo (data/sync-account.json)
```

La cuenta pertenece a la instalación: las rutas `/api/sync` llevan la guarda
`local` (ver [07 — Seguridad](07-securite.md)). `/sync/callback` es una ruta
pública, como el retorno de Discord, pero solo prospera con el nonce que el bot
acaba de generar. La clave se guarda en claro, con permisos restringidos, como
el token del panel: el bot no tiene el cifrado de Electron.

## La sincronización

[`engine.js`](../../../src/sync/engine.js) compara tres huellas por elemento: la
del PC, la del servicio y la base de `data/sync-state.json`. Lo que solo cambió
en un lado pasa al otro. Lo que cambió en ambos pasa por `resolveConflict`: para
una lista, gana el servicio y la versión del PC se guarda al lado, «<nombre>
(other PC)»; una modificación gana a un borrado. Cada envío da la base al
servicio, que responde `409` si el elemento cambió, y la vuelta siguiente lo
retoma.

Una vuelta se lanza al arrancar, cinco segundos después de un cambio que altera
de verdad un elemento, y cada cinco minutos. Sin conexión, la vuelta falla en
silencio y la siguiente lo reintenta.

## El botón de donación

[`support.js`](../../../src/utils/support.js) sigue el mecanismo de Lantern: la
elección vive en `%APPDATA%\WolfGang-PRoxa\soutien.json`, común a las
aplicaciones del autor, y solo cuenta si la cuenta conectada tiene la identidad
`github:194086681`, verificada por el servicio. En IMP, el botón solo se oculta
en la vista del maestro: los invitados siempre lo ven.

## El servicio

El Worker `imp-sync` vive en `cloudflare/` (TypeScript, R2 y D1), con su propio
README para el despliegue, los secretos y las pruebas locales (`wrangler dev`
con `TEST=1`). El bot cambia de dirección con `IMP_SYNC_URL`.

## Trampas

- Una nueva clave sincronizada debe aceptarse en ambos lados: `itemKeyValid` en
  `cloudflare/src/tools.ts` y `buildItems` en `items.js`.
- Un ajuste de servidor añadido a `Database._defaults()` solo viaja si entra en
  `SYNCED_GUILD_KEYS`.
- `getSyncSource()` debe seguir siendo determinista: un orden de claves que
  cambiara de una llamada a otra reenviaría los mismos datos en cada vuelta.
