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
