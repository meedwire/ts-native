---
name: compiler-maintainer
description: Workflow obrigatório para manutenção do compilador e do backend ASM com paridade e governança de IA.
---

# Compiler Maintainer

Use este skill para tarefas em:
- `packages/ts-native-compiler/*`
- `packages/ts-native-asm/*`

## Objetivo
Executar manutenção incremental com paridade de comportamento, escopo controlado e validação determinística.

## Passo 1 — Contexto mínimo obrigatório
Antes de editar, ler:
1. `documentation/reference/ARCHITECTURE.md`
2. `documentation/reference/IR_SPEC.md`
3. `documentation/reference/ABI_SYMBOLS.md`
4. `documentation/governance/AI_GUARDRAILS.md`
5. Se for emitter: `packages/ts-native-compiler/src/llvm/emitter/README.md`
6. Se tocar `packages/ts-native-ui/**`, `packages/ts-native-ui-engine/**`, bridges Android/macOS ou scene tests: `documentation/reference/TS_NATIVE_UI_API_FLOW.md`

## Passo 2 — Especificação mínima da tarefa
Confirmar que a tarefa contém:
- objetivo verificável;
- não-objetivo explícito;
- arquivos permitidos;
- critérios de aceite;
- comandos de validação.

Se faltar algum item, completar premissas no início da execução.

## Passo 3 — Regras de implementação
- Preferir PR pequeno e de escopo único.
- Não expandir para refactor estrutural fora do escopo.
- Evitar quebra de API pública sem decisão explícita.
- Mudança de comportamento requer atualização de matriz/fixtures/docs.
- Mudança de fluxo, API, semântica de renderização, reatividade, dispatch, cache, bridge ou contrato de teste requer atualização da documentação correspondente no mesmo PR: `documentation/reference/TS_NATIVE_UI_API_FLOW.md`, `documentation/reference/SCENE_TEST_API.md`, `documentation/reference/ABI_SYMBOLS.md`, `documentation/reference/KNOWN_ISSUES.md`, `documentation/reference/FEATURE_MATRIX.md`, `AGENTS.md` e/ou `documentation/skills/**`, conforme aplicável. Mudança de API ou fluxo sem doc atualizada é incompleta mesmo com testes passando.
- Para fixtures ou runtime de cena, ler `documentation/reference/SCENE_TEST_API.md` e manter o compilador sem conhecimento de nomes como `describeScene`, `expectLayout` ou `toMatchBox`; bugs de chamada encadeada/object literal devem ser corrigidos como comportamento genérico.

## Passo 4 — Validação obrigatória
Executar:
1. `bun run check:ai`
2. `bun run check:compiler:quick`
3. Quando aplicável: `bun run check:compiler`

## Passo 5 — Formato de saída esperado
Ao finalizar uma tarefa:
- listar o que mudou (por domínio, não por ruído);
- informar resultado dos checks;
- registrar riscos/gaps restantes;
- citar arquivos relevantes alterados.

## Passo 6 — Evidence-Gated Contracts
Para mudanças semânticas, ABI, runtime capabilities, feature contracts, performance, observabilidade, bugs não triviais ou documentação canônica, usar também `documentation/skills/evidence-gated-contract-architecture/SKILL.md`.

Aplicar o método antes da correção:
- cenário controlado;
- primeiro estágio divergente;
- canário no seam afetado;
- contrato de performance quando tocar hot path.
