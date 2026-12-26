# Template de Prompt para Manutenção

Use este template para tarefas de implementação (humano ou IA).
Contratos de referência obrigatórios: `AGENTS.md` e `documentation/governance/AI_GUARDRAILS.md`.

## Objetivo
Descreva o resultado esperado de forma verificável.

## Não-objetivo
Liste explicitamente o que não deve ser alterado nesta tarefa.

## Contexto técnico
- Feature(s) impactada(s):
- Estado atual relevante:
- Arquivos de referência:
- Skills obrigatórios:

## Restrições
- Evidência:
- Primeiro estágio divergente:
- Contrato de performance:
- Canário anti-regressão:
- Arquivos permitidos para alteração:
- Compatibilidade obrigatória (arm64/x86_64, API, etc):
- Limites de escopo:

## Critérios de aceite
- [ ] Comportamento esperado detalhado
- [ ] Sem regressão nos cenários listados
- [ ] Evidence-Gated Contract Architecture aplicado quando a tarefa muda contrato, ABI, performance ou observabilidade
- [ ] `bun run check:ai` executado (bloqueante por padrão)
- [ ] (opcional de diagnóstico) `bun run check:ai:warning`
- [ ] `bun run check:compiler:quick` verde
- [ ] (quando aplicável) `bun run check:compiler` verde
- [ ] (quando aplicável para O1/O2/hot-path) `bun run check:optimizer:perf` verde
- [ ] (quando aplicável para baseline de optimizer) `bun run check:optimizer:baseline` verde
- [ ] Se comportamento mudou: matriz (`feature-matrix.json` + `documentation/reference/FEATURE_MATRIX.md`) e fixtures atualizadas

## Testes esperados
- Unitários:
- Canários de documentação/contrato:
- Fixtures de matriz:
- Smoke compile/run:

## Entregáveis
- Mudanças de código:
- Documentação atualizada:
- Ajuste de matriz de features:
