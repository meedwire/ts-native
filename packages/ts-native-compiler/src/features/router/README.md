# Rotas por arquivo

**Para usar as rotas num app, o guia é [documentation/guide/routes.md](../../../../../documentation/guide/routes.md).** Este arquivo diz só o que esta pasta faz: achar as páginas.

Ela lê `app/` (ou `routes/`, que vale mais se houver as duas) e devolve o endereço, o tipo, os parâmetros e os layouts de cada arquivo. Não gera código nem conhece a UI: quem monta o app recebe a lista
por `ts-native-compiler/provider` (`collectRouterRouteFiles`, `locateRouterAppDirFromSeed`), e quem navega e desenha é o pacote da UI.

| Arquivo | `routePath` | `routeKind` |
| --- | --- | --- |
| `index.tsx` | `/` | `index` |
| `about.tsx` | `/about` | `static` |
| `orders/[id].tsx` | `/orders/[id]` | `dynamic` |
| `orders/[id]/edit.tsx` | `/orders/[id]/edit` | `static` |
| `(app)/menu.tsx` | `/menu` | `static` |
| `_not-found.tsx` | `/_not-found` | `not-found` |
| `_layout.tsx` | nenhum; entra no `layoutChain` das páginas em volta das quais fica | |

- Só `.ts` e `.tsx`. Outro arquivo que começa com `_` não é página, e `[...rest].tsx` também não: é ignorado.
- É erro: não haver `index` na raiz, e dois arquivos com o mesmo endereço.
- `native:router` é o nome da feature, que aparece nos erros. Num programa que não o importa nem é da UI, uma pasta `app/` ou `routes/` é uma pasta como outra.
- Teste: `routeDiscovery.test.ts`.
