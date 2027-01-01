---
name: ts-native-ui-render-pipeline-guardian
description: Fluxo obrigatório para diagnosticar, corrigir e validar qualquer mudança no TS Native UI (packages/ts-native-ui*, hosts do @meedwire/ts-native, exemplos), incluindo layout, estilo, pintura, texto, imagem, rolagem, toque, campos, reatividade, animação, GPU e testes de cena.
---

# Guardião da renderização do TS Native UI

Use junto com `compiler-maintainer` (se tocar o compilador) e `ts-native-ui-css-migration` (se tocar CSS).

## 1. Antes de editar

Declare objetivo verificável, não-objetivo, arquivos permitidos e validação (AGENTS.md §1). Leia só o que a tarefa pede:

| Tarefa | Documento em `documentation/reference/` |
| --- | --- |
| Qualquer uma | `TS_NATIVE_UI_API_FLOW.md`: a cadeia inteira e onde procurar um defeito |
| Achar o arquivo | `TS_NATIVE_UI_MODULE_MAP.md` |
| Rolagem | `TS_NATIVE_UI_SCROLL_FLOW.md` |
| Texto e fonte | `TS_NATIVE_UI_TEXT_FLOW.md` |
| Imagem | `TS_NATIVE_UI_IMAGE_FLOW.md` |
| Campo e teclado | `TS_NATIVE_UI_INPUT_FLOW.md` |
| GPU | `WEBGPU_BACKEND.md` |
| Teste de cena | `SCENE_TEST_API.md` |

## 2. Achar a causa

1. **Reproduza sem janela.** Um defeito visto na tela vira primeiro uma fixture que falha (`SCENE_TEST_API.md`) ou uma tela em `fixtures/screens/<nome>/screens.json`.
2. **Ache o primeiro estágio errado** na ordem da cadeia: árvore → estilo → layout → pintura → GPU → host. O que vem depois dele está certo por dentro.
3. **Separe engine de compilador.** Certo no Bun e errado compilado (`bun run check:ui -- <parte do id>`) é defeito do compilador: corrija lá, com fixture
   própria, sem desviar no motor nem no exemplo.
4. **Compare com o Chrome**, que é o juiz de CSS. Diferença é defeito, não contrato.
5. Aceite a causa quando ela explicar todos os sintomas e o teste falhar sem a correção.

Captura de tela confirma a percepção; não fecha causa e não é aceite.

## 3. Corrigir

- No estágio onde o dado diverge primeiro. Nada de atraso, coordenada fixa ou caso especial.
- **O custo segue o que mudou.** Um clique que troca um texto não pode percorrer a página. Prenda o custo com `expectWorkToRespect` na fixture.
- **Nada de objeto por elemento nem por quadro.** O dado mora nas tabelas de `tables.ts`; campo novo entra lá, e quem o altera marca o que ficou sujo.
- Uma mudança parcial tem que dar o mesmo que a página feita do zero. É o que `as-new.ts` confere depois de cada ação de cena.
- Mexeu em `quad-shader.ts`: `bun run scripts/generate/gen-quad-spirv.ts` e, com um PC, `gen-quad-dxbc.ts`; o modelo em `raster.ts` muda junto.
- Desempenho: meça antes e depois no aparelho, em build de release, sem tocar nele durante a série. Edite só com o ganho provado.

## 4. Validar

| Quando | Comando |
| --- | --- |
| A cada edição | `bun run test:ui` (ou `-- <parte do id>`) |
| Mudou só tipo ou tag de um app | `bun run test:ui -- tipos` |
| Antes de fechar a mudança | `bun run test:ui-native` (compila as cenas em que o compilado já divergiu do Bun) |
| Mudou aparência | `bun run test:ui-chrome <exemplo>/<tela>` |
| Mudou GPU ou tradutor | `bun test --preload ./scripts/dev/bun-engine-preload.ts ./packages/native-webgpu ./packages/ts-native-ui-gpu` e `bun run test:ui-chrome --gpu` |
| Fim do marco | `bun run check:ui` (compila; o Bun não substitui) |
| Mudou host ou aparelho | o skill `run-example-apps` |
| Sempre | `bun run check:ai` |

## 5. Entregar

Fixture registrada em `feature-matrix.json` e `FEATURE_MATRIX.md`; o documento do fluxo que mudou; limitação nova em `KNOWN_ISSUES.md`. No relato: a causa e o
estágio, o teste que a prende, o que foi executado e o que ficou de fora.
