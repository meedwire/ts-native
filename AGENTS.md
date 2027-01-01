# AGENTS.md — Regras de Governança para IA

Este arquivo define regras obrigatórias para manutenção assistida por IA neste monorepo.

## 1) Escopo e intenção obrigatórios por tarefa
Toda tarefa deve declarar antes da implementação:
- objetivo verificável;
- não-objetivo explícito;
- arquivos permitidos para alteração;
- comandos de validação obrigatórios.

Sem esses itens, a tarefa deve ser tratada como incompleta de especificação.

## 2) Política de escopo
- Não alterar arquivos fora do escopo declarado sem autorização explícita.
- Não expandir escopo para refactor estrutural em PR de feature.
- Em caso de conflito de escopo, priorizar correção mínima e registrar limitação.

## 2.1) ts-native e ts-native-ui são projetos INDEPENDENTES

O `ts-native` (`packages/ts-native-compiler`, `packages/ts-native-asm`) é um compilador de
TypeScript para nativo. O `ts-native-ui` usa o `ts-native`; o contrário nunca.
Quem pega o compilador para escrever um programa de terminal tem que poder usá-lo
sem nunca ouvir falar do framework de UI.

Na prática: nenhuma menção a `ntui`/`ts-native-ui` em código de `packages/ts-native-compiler`
ou `packages/ts-native-asm`. Quando o compilador precisar de uma informação que só
o projeto compilado tem, a resposta é um PONTO DE EXTENSÃO (registro), não um nome
escrito no compilador — ver `documentation/reference/ARCHITECTURE.md`.

Verificado por `bun run check:architecture`. A dívida foi ZERADA: os três geradores
de bridge/host saíram do compilador e viraram um provider de módulos virtuais do
pacote `ts-native-ui-app` (`packages/ts-native-ui-app/`),
ligado por descoberta genérica em `packages/ts-native-compiler/src/pipeline/virtual-modules.ts`.
`TS_NATIVE_UI_DEBT` em `scripts/check-architecture.ts` deve permanecer VAZIO;
qualquer entrada nova é retrocesso.

Um pacote declara o provider no `package.json`:

```json
{ "nativeCompiler": { "virtualModuleProvider": "./src/index.ts", "virtualModuleAbiVersion": 1 } }
```

e exporta `createVirtualModules(context)` retornando módulos declarativos
`{ virtualPath, source, excludeFromJniMetadata?, providesSyntheticJniHost? }`.
O compilador não conhece nome de framework: ele injeta os módulos e lê as flags. O que um provider pode usar do compilador é
`ts-native-compiler/provider`.

Cada pasta de `packages/` é instalada sozinha: um pacote importa outro pelo nome, declarado no `package.json`, e nunca por caminho relativo; não há
ciclo (o check cobra). Arquivo de outro pacote que não é módulo (host, fonte) se acha pelo `package.json` do dono, nunca por "a raiz do repositório".

## 2.2) WebGPU (`native-webgpu`, `ts-native-ui-gpu`)

`packages/native-webgpu` é WebGPU para o ts-native (tradutor WGSL→MSL/SPIR-V/HLSL; Metal, Vulkan e Direct3D 12) e **não conhece a UI**: nenhuma
menção a `ntui`/`ts-native-ui` ali. Quem usa é `packages/ts-native-ui-gpu`, o ÚNICO renderer da UI nos quatro sistemas (macOS, iOS, Android e Windows). Não reintroduzir OpenGL nem
desenho no host. Antes de mexer, leia `documentation/reference/WEBGPU_BACKEND.md`. Mudou o tradutor, um backend ou `quad-shader.ts`:
`bun test --preload ./scripts/dev/bun-engine-preload.ts ./packages/native-webgpu ./packages/ts-native-ui-gpu` (os testes de Vulkan rodam com um aparelho ou emulador no `adb`).

## 2.3) O motor da UI

Um só: `packages/ts-native-ui-engine/src/box-tree/`. A tela mora em tabelas numéricas fora do heap, e o custo segue o que mudou. Não criar segundo
caminho, objeto por elemento nem trabalho por quadro sem mudança. A cadeia de execução está em `documentation/reference/TS_NATIVE_UI_API_FLOW.md` e o
papel de cada arquivo em `documentation/reference/TS_NATIVE_UI_MODULE_MAP.md`; `module-map.test.ts` falha se um arquivo entrar ou sair sem o mapa.

## 2.4) Pastas, testes e nomes

O lugar de cada coisa está em `documentation/governance/STANDARDS.md`; `bun run check:structure` (parte do `check:ai`) cobra. Em resumo: exemplo ensina e é raro (`examples/`), caso de teste é fixture (`fixtures/`), teste mora ao lado do código e tem um comando que o roda (`bun run test`).

## 3) Regras técnicas obrigatórias
- Não quebrar contrato público do compilador sem decisão explícita.
- Mudança de comportamento exige atualização de matriz/fixtures/docs:
  - `feature-matrix.json`
  - `documentation/reference/FEATURE_MATRIX.md`
  - docs técnicas relevantes:
    - `documentation/reference/ARCHITECTURE.md`
    - `documentation/reference/IR_SPEC.md`
    - `documentation/reference/ABI_SYMBOLS.md`
    - `documentation/reference/KNOWN_ISSUES.md`
- Para `packages/ts-native-compiler/src/llvm/emitter/*`, respeitar os contratos de `packages/ts-native-compiler/src/llvm/emitter/README.md`.
- Para tarefas que toquem `packages/ts-native-ui*/**`, hosts ou testes de cena, ler antes `documentation/reference/TS_NATIVE_UI_API_FLOW.md`; e o do assunto: `TS_NATIVE_UI_SCROLL_FLOW.md` (rolagem), `TS_NATIVE_UI_TEXT_FLOW.md` (texto, fonte), `TS_NATIVE_UI_IMAGE_FLOW.md`, `TS_NATIVE_UI_INPUT_FLOW.md` (campo e teclado).
- Mudança visual ou de layout começa por um teste que falha: fixture `run` de cena (posição, tamanho, fluxo, crescimento ao entrar filho, custo com `expectWorkToRespect`) ou tela em `fixtures/screens/<nome>/screens.json`, comparada ao Chrome. Captura de tela é diagnóstico, não aceite.
- Teste de UI no dia a dia: `bun run test:ui` (Bun, sem compilar; ver §5). Fixture nova de UI `mode: run` entra sozinha nesse ciclo; se ela diverge no Bun por semântica legítima, registre em `scripts/dev/bun-engine-native-only.json` com o motivo.
- Para a API de testes de cena, seguir `documentation/reference/SCENE_TEST_API.md`: o fluxo `.tsx -> compile -> lower -> emit -> createScene -> layout/paint/hit -> assertions/actions` deve permanecer testável por unidade, sem stubs, sem chamadas manuais de handlers e sem hacks específicos no compilador.
- Para defeitos da UI, identificar primeiro o estágio que diverge (árvore, estilo, layout, pintura, GPU, host) e corrigir nele. Certo no Bun e errado compilado é defeito do compilador.
- **Defeito visto em janela -> primeiro um teste SEM janela que falha; abrir o app é último recurso e nunca é o aceite.** Use `scene.renderPixels`/`expectPixel`/`expectRegion`/`expectElement`/`scene.script` (`documentation/reference/SCENE_TEST_API.md`) ou `bun run test:ui-chrome <exemplo>/<tela>`. Gate do marco: `bun run check:ui`.
- Qualquer alteração que mude fluxo, API, semântica de renderização, reatividade, dispatch, cache, bridge ou contrato de teste deve atualizar a documentação correspondente no mesmo PR. Conforme o caso, atualizar `documentation/reference/TS_NATIVE_UI_API_FLOW.md`, `documentation/reference/SCENE_TEST_API.md`, `documentation/reference/ABI_SYMBOLS.md`, `documentation/reference/KNOWN_ISSUES.md`, `documentation/reference/FEATURE_MATRIX.md`, `AGENTS.md` e/ou os skills em `documentation/skills/**`. Mudança de API ou fluxo sem documentação atualizada é especificação incompleta, mesmo com testes passando.

## 4) Skills locais obrigatórios
Para qualquer tarefa que toque pipeline de renderização TS Native UI, incluindo:
- `packages/ts-native-ui/**`
- `packages/ts-native-ui-engine/**`
- `packages/ts-native-ui-android/**`
- `packages/ts-native-ui-macos/**`
- `packages/ts-native-ui-ios/**`
- `packages/ts-native-ui-windows/**`
- `packages/ts-native-ui-gpu/**`
- `packages/ts-native-ui-test/**`
- hosts, testes de cena, fixtures visuais, entrada, reatividade, rolagem ou scripts de UI

usar sempre o skill local:
- `documentation/skills/ts-native-ui-render-pipeline-guardian/SKILL.md`

Este skill deve ser usado em conjunto com os demais skills obrigatórios quando os escopos se sobrepõem.
Para defeitos de UI, o skill manda reproduzir sem janela, achar o estágio que diverge e só então corrigir; o host real entra quando o defeito depende dele. Planos para esse escopo devem ser executáveis por outro agente sem descoberta adicional.

Para tarefas em:
- `packages/ts-native-compiler/*`
- `packages/ts-native-asm/*`

usar o skill local:
- `documentation/skills/compiler-maintainer/SKILL.md`

Para tarefas em:
- `packages/ts-native-ui-css/**`
- fixtures CSS em `fixtures/checks/ts-native-ui/**`
- integração CSS em `packages/ts-native-ui-engine/**`

usar o skill local:
- `documentation/skills/ts-native-ui-css-migration/SKILL.md`

Para bugs complexos, regressões, problemas de performance, observabilidade, integração host/native, mudanças de contrato público, ABI/runtime contract, feature contracts, feature registry, guardrails, direção de produto ou documentação canônica de contrato, usar também:
- `documentation/skills/evidence-gated-contract-architecture/SKILL.md`

Esta skill é transversal. Ela não substitui skills específicas; deve ser usada em conjunto com `compiler-maintainer`, `ts-native-ui-render-pipeline-guardian` e `ts-native-ui-css-migration` quando os escopos se sobrepõem.

Para **executar/abrir um exemplo** (`examples/*`) num host nativo ou gerar um screenshot do app, usar:
- `documentation/skills/run-example-apps/SKILL.md` — atalho: `bun run scripts/run-example.ts --example=<nome> [--shot=<arquivo.png>]`.

## 5) Checks obrigatórios
Fluxo mínimo local:
1. `bun run check:ai`
2. `bun run check:compiler:quick`
3. Se houver impacto em contrato/runtime/arquitetura: `bun run check:compiler`

**Custo do check completo (medido em 2026-12-11):** `check:compiler` em modo full passou de 22 minutos no Mac com
concorrência 3 e não tinha terminado; ainda segura o lock de CPU e trava todo o resto. Por isso:
- NÃO rodar o check completo durante o trabalho, nem "para ter baseline". Ele roda UMA vez, no fim de um marco
  (antes de checkpoint/PR), e só a pedido do usuário.
- No dia a dia, validar só o que a mudança toca: checagem de tipo (`scripts/dev/type-backlog.ts --modules=...`,
  `diagnosticsOnly`), a fixture da feature, `bun test` do diretório alterado, um teste da régua por vez
  (`scripts/node-compat/node-compat-ported.ts --filter=<teste> --jobs=1`) e `check:ai`/`check:architecture`, que são rápidos.
- Tarefa grande se divide em partes de arquivos disjuntos, cada uma com a sua validação pontual.
- **Testes ao lado do código (compilador, assembly, WebGPU, bibliotecas, kit, scripts): `bun run test <trecho do caminho>`** da área alterada; sem trecho, todos (uns 15 minutos com a máquina dividida), no fim do marco.
- **Ciclo de dia a dia de UI (`packages/ts-native-ui*`, CSS, layout, cena): `bun run test:ui`** (sem gerar código: o motor roda direto no
  Bun via `scripts/dev/bun-engine-preload.ts`; tipos de cada app de `examples/` e das fixtures no verificador do compilador + régua de CSS + fixtures `run` da matriz +
  `bun test` dos pacotes de UI + ações ao acaso nas páginas do exemplo e roteiros dos apps; filtro: `bun run test:ui -- <trecho-do-id>`, ou `-- tipos` só para os tipos).
- **Antes de fechar uma mudança de UI: `bun run test:ui-native`**: um programa só, compilado para macOS, com as cenas em que o compilado já divergiu do Bun
  (getter, objeto mais largo que o tipo, última atribuição, nomes repetidos, `for...of`); a saída tem que ser igual à do Bun. Defeito novo "certo no Bun, errado
  compilado" ganha uma cena ali. O `check:ui` (telas contra o Chrome e todas as fixtures compiladas) roda no fim do marco. **Verde no Bun
  não substitui o compilado**; a fixture que diverge por semântica legítima está em `scripts/dev/bun-engine-native-only.json`, com o motivo.

- **Disco:** o que uma ferramenta guarda ou usa de rascunho vai para o cache da máquina (`kept`/`keep`/`scratchFolder`, `documentation/reference/CHECKS.md`);
  prova feita à mão em `.cache/<nome>` se apaga ao terminar (`bun run cache` mostra, `bun run cache clean <pasta>` tira).

## 6) Enforcement faseado
- Desde **14 de março de 2026**: `check:ai` opera em modo bloqueante (strict) por padrão.
- `check:ai:warning` existe apenas para diagnóstico local durante investigação.
