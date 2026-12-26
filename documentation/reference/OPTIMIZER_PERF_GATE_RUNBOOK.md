# Runbook — Oscilação de Gate de Performance (`check-optimizer-perf`)

## Objetivo
Padronizar a triagem quando o gate de performance do optimizer falha por margem pequena, evitando falso positivo de regressão funcional.

## Assinatura do problema
- Falha em:
  - `bun run check:optimizer:perf`
  - e/ou `bun run check:optimizer:baseline`
- Mensagem típica:
  - `FALHA: razão O2/Bun <x>x > 2.00x`
- Cenário comum:
  - `check:compiler:quick` e testes funcionais verdes;
  - apenas gate de performance falhando por margem curta (`~2.01x` até `~2.03x`).

## Bloco canônico para IA (machine-readable)
```yaml
id: optimizer_perf_ratio_oscillation
scope: local-host-benchmark-noise
primary_signal:
  check_optimizer_perf_failed: true
  ratio_threshold: 2.0
  epsilon: 0.005
secondary_signal:
  functional_checks_green: true
  checksum_expected: 1367292194
classification:
  - flaky_if_ratio_between: [2.0, 2.05]
  - probable_regression_if_ratio_above: 2.05
mandatory_recheck:
  command: "bun run check:optimizer:perf"
  times: 3
decision:
  flaky_when:
    - checksum_matches_all_runs: true
    - median_ratio_after_recheck_lte: 2.05
  regression_when:
    - checksum_mismatch: true
    - structural_assert_failed: true
    - median_ratio_after_recheck_gt: 2.05
report_fields:
  - ratio_samples
  - median_ratio
  - checksum
  - structural_asserts
```

## Procedimento obrigatório
1. Executar `bun run check:optimizer:perf` três vezes.
2. Confirmar checksum (`1367292194`) em todas as execuções.
3. Confirmar asserts estruturais:
   - loop otimizado detectado;
   - sem `__ntsc_performance_tick` no hot loop;
   - sem acesso de slot promovido no back-edge.
4. Classificar:
   - **Oscilação de host**: ratio acima de `2.0`, mas `<= 2.05` com checksum/estrutura corretos.
   - **Regressão real**: checksum divergente, assert estrutural quebrado, ou ratio mediano `> 2.05`.

## Observações
- O gate atual é sensível a ruído de máquina (carga paralela, thermal throttling, frequência dinâmica).
- Não alterar baseline automaticamente ao detectar oscilação.
- Alteração de limite/epsilon só com decisão explícita e atualização de `scripts/compiler/optimizer-baseline.json`.
