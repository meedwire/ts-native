# Native Performance Feature Module

Responsabilidade:
- orquestrar bindings e runtime canônico de `native:performance`.

Fronteira:
- não implementa semântica do runtime;
- usa `features/performance/bindings.ts` apenas para binding discovery;
- injeta runtime executável por `features/performance/runtime/*`.
