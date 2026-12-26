# Native Set Feature Module

Responsabilidade:
- concentrar a orquestração da feature `native:set` (bindings, runtime canônico, pass de rewrite e utilitários de integração no pipeline).

Fronteira:
- não implementa semântica de runtime/IR diretamente;
- delega para:
  - `features/set/bindings.ts` apenas para binding discovery
  - `features/set/runtime/index.ts` para runtime executável
  - `features/set/resolve-pass.ts`

Objetivo:
- permitir composição incremental por feature sem exigir leitura de todo o compilador.
