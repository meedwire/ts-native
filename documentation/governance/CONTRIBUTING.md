# Guia de Contribuição

## Política de PR
- PR pequeno e de escopo único.
- Evitar refactor estrutural em PR de feature.
- Sempre atualizar matriz e docs quando alterar comportamento.
- Respeitar `AGENTS.md` e `documentation/governance/AI_GUARDRAILS.md` como contrato de governança.

## Checklist obrigatório
- [ ] Escopo e não-escopo explícitos na descrição.
- [ ] Mudanças compatíveis com `arm64` e `x86_64`.
- [ ] `bun run check:ai` executado (bloqueante por padrão).
- [ ] (opcional de diagnóstico) `bun run check:ai:warning`.
- [ ] `bun run check:compiler:quick` verde localmente.
- [ ] Se a mudança impacta contrato/runtime, rodar também `bun run check:compiler`.
- [ ] Se a mudança impacta `O1/O2` ou hot-path de loop, rodar `bun run check:optimizer:perf`.
- [ ] Se a mudança impacta `O1/O2` ou baseline de performance/tamanho, rodar `bun run check:optimizer:baseline`.
- [ ] Atualização de docs relevantes (`documentation/reference/ARCHITECTURE.md`, `documentation/reference/IR_SPEC.md`, `documentation/reference/ABI_SYMBOLS.md`, `documentation/reference/KNOWN_ISSUES.md`, `documentation/reference/FEATURE_MATRIX.md`).
- [ ] Se houve mudança de comportamento: atualizar `feature-matrix.json` + fixture(s) afetada(s).

## Fluxo mínimo recomendado
1. Definir objetivo, não-objetivo, arquivos permitidos e critérios de aceite.
2. Implementar alteração em escopo curto.
3. Rodar `bun run check:ai`.
4. Rodar `bun run check:compiler:quick`.
5. Se aplicável, rodar `bun run check:compiler`.
6. Se aplicável, rodar `bun run check:optimizer:perf`.
7. Se aplicável, rodar `bun run check:optimizer:baseline`.
8. Ajustar matriz/fixtures/docs se necessário.
9. Abrir PR com evidência dos checks.
