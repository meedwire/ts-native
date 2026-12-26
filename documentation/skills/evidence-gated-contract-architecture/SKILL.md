---
name: evidence-gated-contract-architecture
description: Use para bugs complexos, regressoes, mudancas de runtime/compiler/UI, performance, observabilidade, integracao host/native ou qualquer tarefa que precise provar causa antes de corrigir. Aplica cenario controlado, telemetria confiavel, primeiro estagio divergente, contrato executavel, canario de regressao e validacao de performance.
---

# Evidence-Gated Contract Architecture

Use este skill quando uma tarefa puder degradar contrato, performance, observabilidade ou confiabilidade entre camadas do projeto.

## Workflow obrigatorio

1. Declare objetivo verificavel, nao-objetivo, arquivos permitidos e comandos de validacao.
2. Defina o pipeline em seams: entrada, estado canonico, transformacao, emissao, host/runtime e observabilidade.
3. Crie ou escolha um cenario controlado antes de corrigir comportamento.
4. Valide a telemetria antes de usar log como prova causal.
5. Correlacione artefatos por identificadores estaveis: `seq`, `frameId`, `key`, `rowId`, feature id, symbol ou outro id equivalente.
6. Identifique o primeiro estagio divergente com pelo menos dois artefatos independentes.
7. Corrija somente o seam divergente; nao compense em camada superior quando a causa esta abaixo.
8. Adicione um contrato executavel no ponto da regressao: fixture `run`, fixture `compile`, canario de assembly, smoke host ou fitness function.
9. Para hot path, adicione contrato de custo alem do contrato funcional.
10. Atualize docs, matriz e skills quando o aprendizado virar regra de desenvolvimento.

## Regras de evidencia

- Screenshot e percepcao visual sao diagnostico auxiliar, nao aceite primario.
- Log corrompido ou nao validado nao pode fechar causa.
- Um bug so esta fechado quando o primeiro ponto de divergencia e reproduzivel por contrato automatizado ou por artefato host confiavel.
- Se a telemetria falhar, corrija observabilidade antes de corrigir comportamento.
- Se uma feature passa localmente mas falha no host, crie canario no bridge/host ou no pacote intermediario, nao no renderer final por suposicao.

## Contrato de performance

- Prefira contadores deterministicos em checks rapidos: command count, revision count, cache hit/miss, repaint count, helper injection, retained/canonical source.
- Use wall-clock apenas em gate especifico com warmup, janela limpa e runbook de oscilacao.
- Logs pesados nao pertencem a janela limpa de performance.
- Hot path deve declarar fast path esperado e fallback permitido.

## Referencias internas

- Para fundamentos cientificos, leia `references/scientific-foundations.md`.
- Para aplicar o metodo em qualquer pipeline, leia `references/contract-seam-method.md`.
- Para contratos numericos do TS Native Core, leia `references/ts-native-core-numeric-contracts.md`.

## Saida esperada de uma tarefa usando este skill

- Evidencia inicial e primeiro estagio divergente.
- Patch restrito ao seam divergente.
- Canario anti-regressao no ponto exato.
- Contrato de performance quando aplicavel.
- Comandos executados e gaps restantes.
