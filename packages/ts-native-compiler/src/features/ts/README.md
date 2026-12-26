# native:ts

## Objetivo
- expor o catálogo documentado de intrínsecos do compilador via `import { ... } from "native:ts"`;
- permitir uso avançado e migração de runtimes de feature sem depender de nomes mágicos implícitos.

## Contrato atual
- a feature não injeta runtime próprio;
- aliases de import são reescritos para o nome canônico pelo pass `features/ts/resolve-pass.ts`;
- a estabilidade dos exports é documentada em `documentation/reference/NATIVE_TS_API.md`.
