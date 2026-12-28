# Documentação do Projeto

Este diretório centraliza a documentação do monorepo por domínio.

## Estrutura
- `documentation/guide/`
  - para quem usa: como funciona, como usar, o que foi difícil.
- `documentation/governance/`
  - contratos operacionais e guardrails de contribuição/IA.
- `documentation/reference/`
  - contratos técnicos canônicos (arquitetura, IR, ABI, features, issues).
- `documentation/skills/`
  - skills locais versionados no repositório.

## Fontes canônicas atuais
- Pastas, testes e nomes: `documentation/governance/STANDARDS.md`
- Versões e tags: `documentation/governance/VERSIONS.md`
- Governança: `documentation/governance/AI_GUARDRAILS.md`
- Contribuição: `documentation/governance/CONTRIBUTING.md`
- Template operacional: `documentation/governance/MAINTENANCE_PROMPT_TEMPLATE.md`
- Direção de produto: `documentation/reference/PRODUCT_DIRECTION.md`
- Mapa dos pacotes: `packages/README.md`
- Arquitetura: `documentation/reference/ARCHITECTURE.md`
- Checks: `documentation/reference/CHECKS.md`
- IR: `documentation/reference/IR_SPEC.md`
- ABI/Símbolos: `documentation/reference/ABI_SYMBOLS.md`
- Matriz de features (humano): `documentation/reference/FEATURE_MATRIX.md`
- Matriz de features (machine-readable): `feature-matrix.json`
- Problemas conhecidos: `documentation/reference/KNOWN_ISSUES.md`
- API dos módulos `native:*`: `documentation/reference/NATIVE_TS_API.md`
- CLI de projeto: `documentation/reference/TS_NATIVE_CLI.md`

## TS Native UI, por ordem de leitura
1. `documentation/reference/TS_NATIVE_UI_API_FLOW.md`: a cadeia de execução, do `.tsx` ao pixel e do toque ao estado.
2. `documentation/reference/TS_NATIVE_UI_MODULE_MAP.md`: o que cada arquivo faz e de quem depende.
3. Por assunto: `TS_NATIVE_UI_SCROLL_FLOW.md`, `TS_NATIVE_UI_TEXT_FLOW.md`, `TS_NATIVE_UI_IMAGE_FLOW.md`, `TS_NATIVE_UI_INPUT_FLOW.md`.
4. `documentation/reference/WEBGPU_BACKEND.md`: o desenho na GPU.
5. `documentation/reference/SCENE_TEST_API.md`: como testar sem janela.
