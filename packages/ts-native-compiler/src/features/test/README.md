# Native Test Feature Module

Responsabilidade:
- orquestrar bindings e runtime canônico de `native:test` no pipeline de compilação.

Fronteira:
- não implementa semântica do runner em si;
- usa `features/test/bindings.ts` apenas para binding discovery;
- injeta runtime executável por `features/test/runtime/index.ts`.
