# Checks do repositório

O que rodar no dia a dia está em `AGENTS.md` §5. Aqui, o que cada check faz, o cache e os controles.

Guardrails de IA (bloqueante por padrão):

```bash
bun run check:ai
```

Guardrails de IA (modo warning, diagnóstico local opcional):

```bash
bun run check:ai:warning
```

Guardrails de IA (bloqueante explícito):

```bash
bun run check:ai:strict
```

Testes que moram ao lado do código (compilador, assembly, WebGPU, bibliotecas, kit e scripts), todos ou só os de um trecho do caminho:

```bash
bun run test
bun run test parser
```

Checks individuais de governança:

```bash
bun run check:structure
bun run check:architecture
bun run check:guardrails
```

Check principal:

```bash
bun run check:compiler
```

Check rápido (ciclo local em milissegundos):

```bash
bun run check:compiler:quick
```

O `quick` usa `--quick-policy=fast` por padrão: roda guardrails, um subconjunto
rápido de testes unitários/CLI smoke e somente fixtures `quickTier=fast` ou
fixtures alteradas diretamente. A cobertura quick antiga permanece explícita:

```bash
bun run check:compiler:quick:coverage
```

O check completo (`check:compiler`) roda a matriz serial por padrão para reduzir
ruído e disputas de recurso em validações locais e CI. O check rápido usa
concorrência controlada na matriz de features.

Profiling do check rápido:

```bash
NTSC_CHECK_COMPILER_PROFILE=1 bun run check:compiler:quick
```

O profiling do runner mede etapas, matriz, fixtures lentas, cache e concorrência.
Para perfilar as compilações unitárias de `tests/compiler.test.ts`, use
`NTSC_COMPILER_TEST_PROFILE=1` explicitamente.

O `check:compiler` usa um cache persistente da máquina, o mesmo para todos os worktrees:
`bounded/check-compiler/v2/cache.sqlite` na pasta do cache (abaixo), com teto de 256 MB.

- **Matriz (por fixture):** cada compilação roda rastreada por
  `packages/ts-native-compiler/src/reuse/trace-preload.ts`, que registra tudo que ela leu,
  sondou ou listou (módulos do compilador, fixture e imports, providers, libs
  do TypeScript, arquivos passados ao clang). A chave do resultado é o estado
  desse conjunto, mais harness (`scripts/check-compiler*.ts`), variáveis
  `NTSC_*`, Bun, clang e SDK. Editar documentação, memória do agente, outro
  pacote ou outro fixture não invalida nada; editar o compilador invalida o que
  o carrega. Um resultado só é gravado se nenhuma dependência mudou durante a
  compilação (outro agente editando).
- **Mesma saída, mesmo resultado:** quando a compilação é refeita (ex.: edição
  no compilador) e o asm e a chamada ao clang saem iguais aos de uma execução
  que passou, o binário não é executado de novo.
- **Testes (`unit`, `cli-unit`):** o `bun test` roda com
  `BUN_OPTIONS=--preload=<rastreador>`, que rastreia também cada processo Bun
  filho; a chave é o estado do que todos leram. Processo que começou e não
  gravou o rastreio invalida a gravação. `ai` segue no hash do repositório
  (sem `documentation/agents/`).
- **Auditoria:** a cada execução ~3 acertos da matriz (no máximo 5% por
  entrada) e 1 em 20 etapas de teste em cache rodam de verdade; divergência
  apaga a entrada e vira falha.
- **Agendamento:** os erros de cache rodam do mais lento para o mais rápido
  (duração da última execução real).
- Falhas não são cacheadas. Asm e binário não são guardados (a v1 guardava e
  juntou 91 GB em 19 h sem reaproveitar nenhum).
- Limitação: o rastreio cobre os processos Bun, não o que um binário nativo
  lê ao rodar (a auditoria existe para pegar isso).
- **Compilador quente (opcional, `NTSC_CHECK_COMPILER_WARM=1`):** workers que
  carregam o `cli.ts` uma vez e compilam vários fixtures, rastreando cada
  pedido à parte (`scripts/build-cache/compile-pool.ts`). Só liga quando o
  `cli.ts` exporta `runCompileCommand`; worker que morre cai para o processo
  novo. O estado de módulo mutado do compilador (que passaria de uma
  compilação para a outra) é vigiado por um teste-guarda em
  `scripts/build-cache/build-cache.test.ts` (`process-state.ts`).

Controles do cache:

```bash
NTSC_CHECK_COMPILER_CACHE=0 bun run check:compiler:quick
NTSC_CHECK_COMPILER_CLEAR_CACHE=1 bun run check:compiler:quick
NTSC_CHECK_COMPILER_VERIFY_CACHE=1 bun run check:compiler:quick
NTSC_CHECK_COMPILER_CACHE_MAX_MB=256 bun run check:compiler:quick   # teto (padrão 256 MB, LRU)
NTSC_CHECK_COMPILER_CACHE_AUDIT=0 bun run check:compiler:quick      # acertos auditados por execução (padrão 3, no máximo 5% por entrada)
NTSC_CHECK_COMPILER_VERIFY_CACHE=1 bun run check:compiler:quick     # audita TODOS os acertos
bun run check:compiler:quick:verify-cache
```

Caso rápido para validar profiling, cache intra-run e duplicatas conhecidas sem
executar a suíte completa:

```bash
bun run check:compiler:profile-case
```

Profiling por flag direta do runner:

```bash
bun run scripts/check-compiler.ts --mode=quick --domain=auto --profile
bun run scripts/check-compiler.ts --mode=quick --domain=auto --quick-policy=coverage --profile
```

Concorrência da matriz de features:

```bash
NTSC_CHECK_COMPILER_MATRIX_CONCURRENCY=4 bun run check:compiler:quick
```

Para casos de teste que só validam assembly, o CLI aceita `--no-link`:

```bash
bun run cli.ts compile fixtures/checks/native-json/native_json_roundtrip_basic.ts -o /tmp/ntsc-json --no-link
```

Gate dedicado de performance do optimizer (`O0` vs `O2`):

```bash
bun run check:optimizer:perf
```

Instalação como a de quem usa: empacota os pacotes, instala fora do repositório, cria os dois moldes, confere os tipos e roda. Rode ao mexer em
`package.json`, no CLI, nos moldes ou em qualquer caminho de arquivo; `--app` também compila a tela.

```bash
bun run check:install
```

## UI: do mais rápido ao mais completo

| Comando | O que pega | Compila |
| --- | --- | --- |
| `bun run support-map --check` | `documentation/guide/support.md` diz algo diferente do que o compilador e o motor fazem; `bun run support-map` escreve a página de novo | peças de JavaScript, um programa por vez |
| `bun run test:ui -- tipos` | erro de tipo (tag, propriedade, import, regra do Strong) em todo app de `examples/` e de `fixtures/screens/` e em toda fixture de UI | não |
| `bun run test:ui` | o de cima, a régua de CSS, as fixtures `run`, os testes dos pacotes, ações ao acaso no app de exemplo e os roteiros de uso (`examples/<app>/tests/journeys.test.ts`) | não |
| `bun run test:ui-native` | o que passa no Bun e muda compilado, nas cenas em que isso já aconteceu | um programa, macOS, `-O0` |
| `bun run check:ui` | todos os testes de `examples/` (sozinhos: `test:ui -- exemplos`), os testes que compilam (`*.native.test.ts`), as telas contra o Chrome e as fixtures compiladas; no fim do marco | sim |

Um teste de pacote de UI que compila um programa se chama `*.native.test.ts`: o `test:ui` não o roda. Os testes ao acaso rodam em até 3 processos, cada um com as
suas sequências (`LAB_RUNS`, 3 por padrão, a partir de `LAB_FROM`).

**Tipos** (`scripts/dev/ui-types.ts`). O Bun roda sem olhar tipo. Aqui o verificador do compilador, no modo Strong e só com diagnóstico, lê o programa que o
`ts-native build` faz para macOS de cada app, com as páginas de `app/`. Todos os apps são um programa só para ele, e o motor é conferido uma vez. A resposta fica
no cache pelo conteúdo das fontes. Uma pasta de `examples/` ou de `fixtures/screens/` sem `ui.tsx` nem `main.tsx` é erro. Não vê: arquivo só de outra
plataforma (`.android.ts`, `.windows.ts`) e o que o compilador recusa depois dos tipos (KNOWN_ISSUES §400).

**Compilado** (`test:ui-native`). É o `check:ui` com a fixture `ts_native_ui_compiled_like_bun`: a saída do programa é, linha por linha, a do Bun. Forma de código
certa no Bun e errada compilada vira uma cena em `fixtures/checks/ts-native-ui/compiled_like_bun/shapes.tsx`; cena que já é fixture entra por `import`. Uma biblioteca que o
app só paga se importar é um programa à parte, com o id começando por `ts_native_ui_compiled_like_bun_` (`_react`): `check:budget --ui` mede o primeiro. Só compila de novo
quando muda uma fonte do compilador ou do motor, ou um arquivo que a fixture importa.

**Custo** (2026-12-25, Mac de 8 núcleos com outras compilações em curso, carga 110 a 160): `test:ui` com cache quente usa ~115 s de CPU, em 43 s de relógio; os tipos, a
frio, ~75 s de CPU, e 0,3 s guardados; `test:ui-native`, ~90 s de CPU ao compilar e 3 s guardado.
## O que uma mudança custa a quem não a usa

`bun run check:budget` compila em `-O2` os programas de `benchmarks/budget/programs` (trabalho) e de `benchmarks/binary-size/programs` (o que cada import traz) e
compara com `benchmarks/budget/baseline.json`: bytes das seções do binário (+0,5%; o arquivo arredonda para páginas de 16 KB e enganaria), instruções executadas (+2%) e pico de memória (+8%). Conta instruções, e não tempo, porque o
número quase não muda com a máquina ocupada (só nos programas de trabalho: num programa minúsculo o início do processo é quase tudo e oscila 5%). `-- --ui` inclui as cenas do `test:ui-native`. `-- --write` grava uma base nova, com o motivo no commit. Só Mac arm64.

## Programas ao acaso

Defeito que não dá erro, só resposta errada, aparece quando ninguém escolhe o programa. `scripts/fuzz/` escreve programas de TS Native Strong ao
acaso, sempre com tipo certo e sempre com fim, e compara o que cada um imprime compilado com o que imprime no Bun.

```bash
bun run check:fuzz        # dia a dia: o corpus, 16 programas e 8 de threads, sempre os mesmos
bun run check:fuzz:long   # fim de marco: 1000 programas e 200 de threads, com sementes novas a cada dia; em segundo plano
```

- Cada programa roda em O0 e em O2 com uma coleta de memória a cada 997 alocações (`NTSC_GC_STRESS`, arm64). Se a diferença some sem a coleta
  forçada, o relatório diz `O2+gc`; senão, `O2`.
- `ok` é igual ao Bun. `DIFFERENT` (outra resposta), `CRASH`, `COMPILER` (não compilou) e `TIMEOUT` são achados. O limite é 40 vezes o tempo do Bun, no mínimo
  60 s, tentado de novo com o quádruplo, e só conta o tempo em que a máquina está acordada. `untyped` é programa que o
  gerador fez errado: conserte o gerador. O fim do relatório junta os achados que têm a mesma forma.
- Metade do custo de uma compilação é igual para qualquer programa, então vão 8 em cada (`--together`); quando um lote falha, ele é partido
  até sobrar o culpado. `all-...` no relatório é defeito que só existe com os programas juntos.
- `--at-once=N` são as compilações ao mesmo tempo (2). `--without=async,classes` tira construções, para ver além de um defeito.
- O programa que falhou fica em `.cache/fuzz/<nome>.ts`. `bun scripts/fuzz/reduce.ts .cache/fuzz/s12.ts` acha o menor que ainda falha igual.

O gerador escreve classes com herança, getters e campos entre métodos, `?.` em campo, método e getter, objeto mais largo que o tipo ou com os
campos noutra ordem, closures que mudam o que capturam, uniões, `Map` e `Set`, exceções, `async`, frações e muita alocação. `--threads` usa outro
(`threads.ts`): `parallel`, `background` e `worker`, com respostas que não dependem de quem chegou primeiro.

**Um achado vira teste.** O programa reduzido vai para `scripts/fuzz/corpus/open/` com o motivo na primeira linha, e a construção entra em `OPEN`
(`generate.ts`) para não esconder os outros. Quem corrige passa o arquivo para `scripts/fuzz/corpus/` e tira a construção de `OPEN`;
`bun scripts/fuzz/run.ts 1 0 --corpus --open` diz se já dá. Guarde o programa, não a semente: mudar o gerador muda o que toda semente escreve.

## Roteiros de um app inteiro

`examples/app de pedidos/tests/journeys/` são os dois roteiros do vídeo do app de pedidos, no computador e no celular: do login ao tema escuro, com pedido
criado, comanda fechada, conta dividida e configuração mudada. Rodam sem janela, com relógio fixo e dados novos. Cada passo exige que o próprio
elemento receba o toque e confere o que a tela passou a dizer e o que deixou de dizer.

```bash
bun test --preload ./scripts/dev/bun-engine-preload.ts examples/app de pedidos/tests/journeys.test.ts
bun examples/app de pedidos/tests/journeys/run-native.ts   # compilado para o Mac, três voltas, com a memória no fim
```

Também falham se a tela parada ainda trabalha, se um quadro custa mais que os limites de `run.ts` ou se a memória cresce de uma volta para outra.
`JOURNEY_TRACE=<arquivo>` escreve o que surgiu e o que sumiu em cada passo: é de onde se tira a verificação de um passo novo.
No `check:ui`, cada etapa tem até 30 min (as telas contra o Chrome levaram 16 com a máquina ocupada) e cada fixture 15; o que passa do limite é parado, diz isso e conta como falha.

## Cache e saídas: uma pasta, um teto, um comando

Tudo que o compilador e os scripts guardam entre execuções mora numa pasta da máquina, igual para todos os worktrees e para quem instala os
pacotes: `~/Library/Caches/ts-native` no Mac, `$XDG_CACHE_HOME/ts-native` (ou `~/.cache/ts-native`) no resto. Código em
`packages/ts-native-compiler/src/pipeline/cache-root.ts`, exportado como `ts-native-compiler/cache`.

| Lugar | O que é | Quando sai |
| --- | --- | --- |
| `<tipo>/<digest>` | feito uma vez e só lido depois; o nome tem o digest de tudo que muda o conteúdo | acima do teto (o usado há mais tempo primeiro, até 80%) ou sem uso há 30 dias; usado há menos de 10 min não sai |
| `bounded/<nome>/` | guarda com limite próprio (SQLite do `check:compiler`) | pelo limite dele |
| `scratch/<pid>-<nome>-*` | trabalho de um processo | no fim do processo; se ele morreu, quando o próximo começa |

- O compilador guarda ali o `.o` de cada parte de um programa grande (tipo `object`): repetir uma compilação ou mudar uma tela só monta o que
  mudou. Para medir uma compilação do zero, aponte `TS_NATIVE_CACHE` para uma pasta vazia; o `.s` é gerado inteiro sempre.
- A matriz do `check:compiler` apaga o binário e o assembly de cada item assim que o último teste que os usa termina.
- Fica ali também o executável do Mac (tipo `mac-host`): `main.swift` compilado contra o que a biblioteca do app exporta. É o mesmo para todo app que exporta o mesmo, então o
  segundo projeto não o compila.
- `TS_NATIVE_CACHE` muda a pasta e `TS_NATIVE_CACHE_MAX_MB` o teto (padrão 2048).
- `bun run cache` mostra o que ocupa espaço, em todos os checkouts. `bun run cache clean` esvazia o cache da máquina, as saídas das ferramentas
  neste checkout e os temporários do projeto sem uso há um dia; com nomes de pastas (`bun run cache clean .cache/minha-prova`) tira também essas.
  `--dry` só diz o que sairia. Checkout do git, arquivo versionado, pasta em uso por um processo e `.cache/coord` nunca saem.
- Fora do repositório: `ts-native cache` e `ts-native cache clean`.
- Script ou ferramenta nova não usa `mkdtempSync` nem `.cache/<nome>` para guardar: usa `scratchFolder`, ou `kept` e `keep` do mesmo módulo.
  `bun test` já põe o temporário do sistema numa pasta de trabalho (`bunfig.toml`, `scripts/lib/test-scratch.ts`).
- `.cache/<nome>` fica para prova feita à mão, que é de quem a fez: apague ao terminar. Acima de 2 GB num checkout o `check:ai` avisa.
