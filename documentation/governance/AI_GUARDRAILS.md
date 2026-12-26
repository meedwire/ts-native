# AI_GUARDRAILS — Contrato Canônico de Guardrails

## Objetivo
Definir restrições técnicas e operacionais para manter consistência arquitetural e facilitar manutenção por IA.

Documento complementar obrigatório de direção de produto:
- `documentation/reference/PRODUCT_DIRECTION.md`

Quando uma mudança afetar decisões de produto, TSX, UI, surface React-like, reatividade ou threading, `PRODUCT_DIRECTION.md` deve ser tratado como fonte canônica junto com este documento.

## 1) Fronteiras de import (hard rules)
- `packages/ts-native-compiler/src/index.ts` e consumidores externos devem usar a API pública em `packages/ts-native-compiler/src/llvm/emit.ts`.
- Arquivos fora de `packages/ts-native-compiler/src/llvm/*` não devem importar `packages/ts-native-compiler/src/llvm/emitter/*`.
- `packages/ts-native-compiler/src/llvm/emitter/*` não pode importar `packages/ts-native-compiler/src/parser/*`.
- Consumidores do builder ASM devem importar `packages/ts-native-asm/src/index.ts`.
- Imports diretos de `packages/ts-native-asm/src/arch/*` fora do próprio pacote ASM são proibidos.

## 2) Contrato estrutural do emitter
- `packages/ts-native-compiler/src/llvm/emit.ts` é fachada pública (coordenação/export), sem lógica de domínio extensa.
- Cada arquivo em `packages/ts-native-compiler/src/llvm/emitter/*.ts` deve:
  - ter comentário de responsabilidade no topo;
  - referenciar `./README.md`;
  - manter responsabilidade coesa por domínio.
- Proibido em `packages/ts-native-compiler/src/**`:
  - uso de `emitRaw(...)`;
  - branch explícito por arquitetura no emitter (`ctx.arch`, `=== "x86_64"`, `=== "arm64"`).
- `expr.ts` e `statements-exceptions.ts` não podem montar layout manual de heap para `Object/Array/Function/Error`.
  - usar `llvm/emitter/runtime-core.ts` + `AssemblyBuilder` tipado.
- Nomes legacy abaixo não podem reaparecer fora de hints canônicos:
  - `objectLiteralBySlot`
  - `arrayElementsBySlot`
  - `functionParamObjectLiteralHints`
- `runtime-values.ts` deve permanecer puro (sem `AssemblyBuilder`).
- Value Core hard rules:
  - proibido reintroduzir semântica de sentinela `value == 0` para decisões de nullish/truthy;
  - bypass de helpers canônicos (`emitTruthyFlag`/`emitNullishFlag`) é proibido fora do contrato de `value-tags.ts` (com allowlist técnica explícita apenas para pontos legados controlados);
  - caches legados de string (`varStringData`, `varStringKnownLength`, `varStringFromPtrBySlot`) só podem existir na allowlist de arquivos de hint.
- TS Native Strong hard rules:
  - `any`, index signature aberta, `eval`, `with`, `__proto__` e `Object.setPrototypeOf` devem falhar em compilação;
  - acesso dinâmico por chave em objeto deve ser literal (ou união literal fechada);
  - `delete` só pode ocorrer em campo opcional.
  - caminho tipado de propriedade deve passar por `resolve-typed-layout-pass` e IR canônica (`LoadField/StoreField/CheckPresence/SetPresence/ClearPresence`), evitando lookup dinâmico em casos resolvidos.
  - caminho canônico de `native:map` deve passar por `features/map/resolve-pass.ts` e intrínsecos `__ntsc_map_*`, evitando `_ntsc_get_property/_ntsc_get_index`.
  - caminho canônico de `native:set` deve passar por `features/set/resolve-pass.ts` e intrínsecos `__ntsc_set_*`, evitando `_ntsc_get_property/_ntsc_get_index`.

## 2.1) Composição por feature (compiler)
- Novas features nativas devem expor fachada em `packages/ts-native-compiler/src/features/<feature>/index.ts`.
- Toda feature nativa deve declarar contrato machine-readable em `packages/ts-native-compiler/src/features/<feature>/feature.contract.json`.
- `packages/ts-native-compiler/src/index.ts` deve orquestrar somente por `packages/ts-native-compiler/src/features/registry.ts`.
- Uma feature é a sua pasta inteira. Fora de `features/`, nenhum arquivo do compilador importa `bindings.ts`, `*-pass.ts` ou `runtime/` de uma feature: use o `index.ts` dela ou o registry (regra `feature-internals-private` do `check:architecture`).
- Toda nova feature nativa precisa entrar no registry canônico com ordem explícita e determinística.
- Nova feature deve entrar via gerador `bun run feature:new ...` para evitar divergência de padrão.
- Features canônicas atuais no registry: `native:test`, `native:performance`, `native:map`, `native:set`, `native:time`, `native:string`, `native:json`, `native:ts`, `native:console`, `native:objects`, `native:async`.
- `native:date` é feature do compilador (`features/date/`). Feature de terceiros entra como pacote instalável com contrato `nativeCompiler` em `package.json`.
- UI não deve ser acoplada ao core do compilador.
- A direção oficial é manter UI como família de features/bibliotecas instaláveis (`ts-native-ui` e dependências correlatas), preservando `ts-native` como linguagem/plataforma neutra para backend e frontend.
- TSX não deve ser implementado como sinônimo de DOM ou React runtime; qualquer desenho de TSX deve respeitar o contrato de `documentation/reference/PRODUCT_DIRECTION.md`.
- Se o projeto evoluir para tipos físicos/memory-oriented (`native:types` ou equivalente), a IA deve priorizar:
  - surface compatível com JavaScript;
  - lowering/otimização especial no compilador;
  - evitar sintaxe mágica nova quando uma API portável resolver o problema.
- `runtime/manifest.ts` deve ser genérico por `FeatureModule`; é proibido hardcode de bindings nativos nesse arquivo.
- `packages/ts-native-compiler/src/index.ts` não deve ramificar por `state.feature.id`; decisões por feature devem morar nos hooks do contrato.
- Intrínsecos do compilador devem ser descobertos via `import { ... } from "native:ts"` e pelo catálogo `documentation/reference/NATIVE_TS_API.md`; inventar nomes `__ntsc_*` localmente é proibido.
- Runtime de feature externa deve preferir APIs públicas de `native:*`; quando precisar de intrínseco do compilador, deve importá-lo de `native:ts`, nunca depender de global implícita.
- Runtime injetado de feature só pode usar `named imports` de módulos `native:*`; formas `default` e `namespace` continuam proibidas nesse caminho.
- `FeatureModule` não pode reintroduzir `buildRuntimeSource()`; o contrato canônico usa apenas `runtimeModules()`.
- Toda feature registrada deve declarar explicitamente:
  - `requiresFeatures`
  - `runtimeEntries`
- Feature externa deve declarar o mesmo contrato estrutural em `package.json.nativeCompiler`:
  - `featureId`
  - `entry`
  - `types`
  - `abiVersion`
  - `requiresFeatures`
  - `runtimeEntries`
- Guardrail bloqueante para "sem decisão implícita":
  - contrato obrigatório por feature registrada;
  - `docs`, `fixtures`, `tests` e `matrixIds` obrigatórios e existentes;
  - `capability.mode=manifest-key` exige chave em `RuntimeCapabilityManifest` e em `createEmptyRuntimeCapabilityManifest`.

## 3) Governança de mudança de comportamento
- Toda mudança observável deve atualizar:
  - `feature-matrix.json` (fonte machine-readable),
  - `documentation/reference/FEATURE_MATRIX.md` (visão humana),
  - fixture(s) correspondente(s).
- Problema conhecido novo deve ser registrado em `documentation/reference/KNOWN_ISSUES.md` com reprodução mínima.
- Mudança em contrato de valor/runtime deve atualizar:
  - `documentation/reference/VALUE_ABI.md`
  - `documentation/reference/RUNTIME_CAPABILITIES.md`
- Mudança de direção de produto/arquitetura de superfície deve atualizar:
  - `documentation/reference/PRODUCT_DIRECTION.md`
  - `documentation/reference/ARCHITECTURE.md`
  - este arquivo quando houver nova regra explícita para IA

## 4) Política de PR
- PR pequeno, escopo único e decisão explícita.
- Não misturar feature nova com refactor estrutural grande.
- Sem decisões implícitas: critérios de aceite e comandos de validação devem estar no texto da tarefa/PR.

## 5) Gating e enforcement
- `check:ai`:
  - executa `check-architecture` e `check-guardrails`;
  - bloqueante por padrão (strict) desde 14/03/2026;
  - `check:ai:warning` existe apenas para diagnóstico local opcional.
- `check:ai:strict` é sempre bloqueante.

## 7) Guardrails do optimizer
- `optLevel` default do compilador deve permanecer `O0`.
- Qualquer erro de verificação interna do optimizer (CFG/SSA/regalloc) deve falhar a compilação com diagnóstico `[opt:<stage>]`.
- Não introduzir fallback silencioso para `O0` quando `O1/O2` estiverem ativos.
- Alteração de comportamento/performance em caminhos `O1/O2` exige:
  - fixture(s) dedicadas na matriz,
  - benchmark em `scripts/compiler/check-optimizer-perf.ts`,
  - baseline canônica em `scripts/compiler/optimizer-baseline.json` validada por `scripts/compiler/check-optimizer-baseline.ts`,
  - atualização de documentação técnica.
- Triagem de oscilação do gate de performance:
  - usar obrigatoriamente `documentation/reference/OPTIMIZER_PERF_GATE_RUNBOOK.md`;
  - não classificar como regressão real sem validar checksum + asserts estruturais + recheck em 3 execuções.

## 6) Contrato de módulos locais (P2)
- Suporte obrigatório:
  - `import { a }`, `import { a as b }`, `import x`, `import * as ns`
  - `export const/function`, `export { local as exposed }`, `export default function Nomeada`, `export { local as default }`, `export { a as b } from "./m"`.
- Fail-fast obrigatório:
  - ciclos de import,
  - `export * from`,
  - `export default <expressão>`.

## 8) Evidence-Gated Contract Architecture
Mudanças em contrato público, ABI, runtime capability, feature contract, feature registry, observabilidade, performance ou arquitetura devem usar `documentation/skills/evidence-gated-contract-architecture/SKILL.md`.

Regras bloqueantes:
- declarar evidência antes da correção;
- identificar o primeiro estágio divergente quando houver bug ou regressão;
- corrigir somente o seam divergente;
- adicionar canário no ponto exato onde a regressão escapou;
- adicionar contrato de custo para hot path;
- atualizar documentação humana e fonte machine-readable quando comportamento observável mudar.
