# Native Map Feature Module

Responsabilidade:
- concentrar a orquestração da feature `native:map` (bindings, runtime canônico, pass de rewrite e utilitários de integração no pipeline).

Fronteira:
- não implementa semântica de runtime/IR diretamente;
- delega para:
  - `features/map/bindings.ts` apenas para binding discovery
  - `features/map/runtime/index.ts` para runtime executável
  - `features/map/resolve-pass.ts`

Objetivo:
- permitir composição incremental por feature sem exigir leitura de todo o compilador.

## Campo de base opcional

Para `box?.fields.get(key())` e `box?.fields.size`, o passe identifica o campo pelo tipo de `native:map`. A guarda no intrínseco avalia `box` uma vez. Se a base for nula ou indefinida, o resultado é `undefined` e a chave não é avaliada. Parênteses que encerram a cadeia antes da chamada impedem essa transformação.

## `Map.groupBy`

`Map.groupBy(itens, chave)` vira `__ntsc_map_group_by(lista, chave)`. A lista vem da mesma função que atende `Array.from` e o spread, então serve qualquer coisa que `for...of` percorre. A função está em `runtime/group-by.ts`, que só entra num
programa que a chama. Sobre um `Map` ou `Set`, o tipo de cada item vem com `undefined`, que é do tipo do iterador (KNOWN_ISSUES §643). Conferido contra o Node: `native_map_group_by` (+`_o2`).
