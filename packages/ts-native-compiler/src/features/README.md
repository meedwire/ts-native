# Feature Modules

Objetivo: organizar funcionalidades do compilador por feature vertical para reduzir acoplamento e custo de contexto em manutenção assistida por IA.

Contrato:
- cada feature expõe uma fachada em `features/<name>/index.ts`;
- `packages/ts-native-compiler/src/index.ts` orquestra o pipeline via `features/registry.ts`;
- o que é da feature mora na pasta dela: `bindings.ts` (nomes importados), `resolve-pass.ts` (reescrita para intrínsecos), `runtime/` (implementação em TypeScript), contrato, README e testes;
- de fora só se importa o `index.ts` e os vocabulários publicados (`ts/catalog.ts`, `ffi/jni-table.ts`); `check:architecture` cobra.

A lista das features, na ordem em que entram, é `registry.ts`.
