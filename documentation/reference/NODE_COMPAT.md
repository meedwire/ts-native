# Diagnóstico de compatibilidade com Node.js

## Escopo

Objetivo verificável: baixar um corpus upstream fixo e intacto, inventariar suas
dependências e registrar tentativas originais contra o compilador `ts-native`.
O projeto aqui é `ts-native`/`ntsc`; este diagnóstico não testa o pacote `ts-node`.

Não-objetivos: implementar compatibilidade Node, modificar o compilador,
converter JavaScript em TypeScript, substituir assertions ou declarar uma
porcentagem de conformidade Node a partir de um inventário.

Arquivos de implementação: `scripts/node-compat/node-compat.ts` e este documento. Download
e metadados ficam em `.cache/node-compat/`; resultados em `out/node-compat/`.
Ambas as raízes já são ignoradas pelo Git. A suíte mantém seu arquivo `LICENSE`
e não é vendorizada no repositório.

Validação obrigatória desta ferramenta:

```sh
bun run scripts/node-compat/node-compat.ts
bun run check:ai
bun run check:compiler:quick
```

Não há mudança de contrato/runtime/arquitetura do compilador nesta tarefa.

## Uso

```sh
# Download, inventário completo e amostra fixa de 12 entradas.
bun run scripts/node-compat/node-compat.ts

# Somente download/inventário, sem executar testes.
bun run scripts/node-compat/node-compat.ts --inventory-only

# Seleção explícita por substring, ordenada e limitada.
bun run scripts/node-compat/node-compat.ts --filter=test-path- --limit=20 --timeout-ms=30000
```

A primeira execução precisa de rede, Git, Node, Bun e do toolchain nativo usado
pelo CLI. O checkout é esparso (`test`, `tools`, `doc/contributing`, além dos
arquivos da raiz) e usa Node `v22.22.2`, commit
`2645dc73720b1b4f27c49f395d3c66025ce126cc`. Essa versão corresponde ao Node
instalado na coleta inicial; não é uma escolha automática da versão mais nova.
A ferramenta recusa outro HEAD e alterações no checkout. Reexecuções usam o
cache; evite rodar instâncias simultâneas, pois compartilham cache/resultados.

Um `package.json` com `type: commonjs` é criado **fora** do checkout, em
`.cache/node-compat/`, para impedir que os testes `.js` herdem o `type: module`
do monorepo. Nenhum texto de teste é alterado. O arquivo original é passado
diretamente ao Node e ao CLI de compilação.

Os artefatos são:

- `out/node-compat/report.md`: resumo legível da última execução;
- `out/node-compat/report.json`: inventário, seleção, hashes SHA-256 dos testes,
  versão do host, commit/estado local do compilador e todas as saídas;
- `out/node-compat/probes/test/<suite>/<arquivo>/result.json`: comandos,
  stdout/stderr, exit code, sinal e erro de subprocesso por tentativa.

Os relatórios principais são substituídos a cada execução. Diretórios de probes
anteriores podem permanecer; a lista `probes` no relatório principal define
quais pertencem à coleta atual. Preserve uma cópia dos relatórios antes de
comparar revisões. O estado sujo do compilador é registrado, mas não constitui
um snapshot recuperável dos arquivos locais.

## Como interpretar

O inventário seleciona arquivos rastreados `test-*.js`, `test-*.cjs` e
`test-*.mjs`, excluindo `test/fixtures` e `test/common`. Não é o total de todos
os testes do Node: suites C++, WPT, arquivos com outras convenções e subtestes
internos ficam fora desse denominador. Módulos importados/requeridos por nome
literal são extraídos via AST; a análise é direta, sem expandir dependências
transitivas, aliases de `require` ou chamadas dinâmicas. Contagens de builtin
representam arquivos que o referenciam, não APIs suportadas pelo compilador.

Pipeline observado: fonte original → entrada do compilador → compilação/link
→ execução do binário → comparação com o Node. Cada processo tem timeout e
captura independente de stdout, stderr, exit code, erro e sinal.

O timeout encerra o processo imediato, sem isolamento de árvore de processos.
Filtros que selecionem testes com subprocessos precisam de um executor que
limpe os descendentes antes de usar a coleta como gate. O ambiente é herdado;
o relatório inclui nomes e hashes dos valores de `NODE_*`, `NTSC_*` e `TZ`
para sinalizar diferenças sem gravar seus valores. Isso não isola todos os
fatores externos de uma baseline.

`blocked-entry-format` identifica o diagnóstico de entrada não encontrada no
programa TypeScript; `compile-rejected` preserva outra rejeição de compilação;
`compile-infrastructure-failure` registra timeout, sinal ou erro de subprocesso.
Só há tentativa de execução nativa após compilação bem-sucedida.

A baseline registra `passed`, `failed`, `skipped` ou `not-run-flags`.
Testes com `// Flags:` não são executados na baseline simplificada; o runner
upstream precisa tratar flags, substituições e condições de build. Outros
testes podem exigir um Node construído do source, addons, certificados,
recursos do SO ou requisitos registrados em `.status`. Esse comando não
substitui o runner upstream [`tools/test.py`](https://github.com/nodejs/node/blob/v22.22.2/tools/test.py).
Consulte também [as instruções de testes do Node](https://github.com/nodejs/node/blob/v22.22.2/BUILDING.md#running-tests).

Uma execução nativa coincidente com a baseline é
`execution-match-candidate`: precisa de revisão de alcance das assertions,
requisitos do runner e comportamento assíncrono antes de virar evidência de
conformidade. A ferramenta não calcula percentual de compatibilidade e retorna
zero para um diagnóstico concluído com lacunas. Erros de download,
proveniência, configuração ou gravação do relatório retornam erro.

## Evidência inicial e próximos bloqueios

Na coleta inicial em macOS/arm64, 4.704 entradas foram inventariadas. A primeira
amostra encontrou o mesmo diagnóstico nas 12 tentativas `.js`:
`[compile] entry não encontrado no programa`. A baseline Node validou todas
as 12 entradas da amostra padrão, sem flags especiais.

A evidência desse primeiro estágio é o source upstream com hash preservado,
a baseline em Node e o diagnóstico independente do CLI. A configuração em
`packages/ts-native-compiler/src/pipeline/compiler-options.ts` não habilita `allowJs`.
Isso impede medir semântica TypeScript usando diretamente essas entradas.

Depois desse bloqueio existem lacunas distintas a avaliar:

- `require`, `module.exports` e o harness `test/common` dependem do ambiente Node;
- o alias explícito atual `node:net` não representa todos os builtins;
- `native:buffer`, `native:events`, `native:stream` e `native:timers` têm contratos
  próprios, que não garantem equivalência automática com suas APIs Node;
- o transporte de `native:net` usa registry em processo, conforme seu README;
  não demonstra sockets reais do Node;
- `native:timers` exclui globals, `node:timers`, microtasks e `ref/unref`.

Para medir avanço da linguagem hoje, mantenha os fixtures executáveis da matriz
do compilador como evidência principal. Uma futura trilha de testes adaptados
deve registrar source/hash de origem e cada adaptação, preservando a trilha
original separada. Remover o harness ou trocar assertions por mocks não prova
que o teste upstream passou.

## Régua dos portes tipados (`tests/node/parallel`, 2026-10-02)

Os testes oficiais do Node v22.22.2 (`test/parallel/test-<módulo>-*.js|mjs`)
viram TypeScript tipado no modo TS Native Strong, com a lógica intacta. Só o
que o TypeScript e o ES module exigem muda; cada adaptação fica no cabeçalho
do porte. Um porte só vale se passa no Node antes de contar para o ntsc.

```sh
bun run scripts/node-compat/port.ts --module=http [--force] [test-http-x ...]
bun run scripts/node-compat/node-compat-ported.ts --module=http --jobs=6
bun run scripts/node-compat/node-compat-ported.ts --filter=test-net-,test-tls- --jobs=6
```

### Fora da meta (`tests/node/out-of-scope.json`)

O ts-native prioriza segurança, tipagem forte e performance (decisão 2026-12-11): teste que só existe por
dinamismo do Node, ou por API que o ts-native decidiu NÃO oferecer, fica fora da meta e sai do denominador.

- Formato: `{ "<test-nome-sem-.ts>": { "reason": "<categoria>", "detail": "<1 linha>" } }`. Categorias
  (`scripts/node-compat/out-of-scope.ts`): `gc-global`, `execpath-interpreter`, `node-internal`, `strong-dynamic`.
  Nome sem porte em `tests/node/parallel`, categoria inválida ou `detail` vazio é erro nas duas réguas.
- Regra de entrada: só com decisão registrada (KNOWN_ISSUES) ou quando a ÚNICA causa restante é interna/dinâmica,
  conferida com os erros completos de `compileToAssembly({ diagnosticsOnly: true })`. Trabalho de porte pendente
  (tipo implícito, `unknown`, d.ts que falta, runtime que não implementa) NÃO é fora da meta. Módulo inexistente
  (`async_hooks`, `dgram`, `cluster`, `perf_hooks`, `domain`) e API ausente no runtime seguem na meta.
- `scripts/node-compat/node-compat-ported.ts`: os testes da lista NÃO são executados (saem como `skip (out of scope: <categoria>)`);
  `--include-out-of-scope` os executa mesmo assim (diagnóstico). Tabela final: total (upstream), fora da meta, na meta,
  passam na meta, `% in-scope` (sobre os na meta) e `% raw` (sobre o total; sem `--include-out-of-scope` ele não conta
  os pulados). A coluna `ntsc % of upstream` antiga continua.
- `scripts/dev/type-backlog.ts`: os da lista não são analisados (saem das causas); a tabela por módulo conta
  quantos compilam (relatório da régua mais nova + agora) com `% in-scope` e `% raw` (este conta os fora da meta que compilam).
- Guarda automática `execpath-interpreter` (KNOWN_ISSUES §263): teste cujo PRÓPRIO arquivo (não `tests/node/common`),
  sem comentários, cita `execPath`, `argv0`, `execArgv`, `process.argv[0]` ou `const [x] = process.argv` entra na lista sozinho,
  sem estar no JSON (o JSON manual tem precedência). Falso positivo é aceito; exceção só em `EXECPATH_SAFE`
  (`scripts/node-compat/out-of-scope.ts`), para quem foi LIDO e só usa o valor como dado (hoje 2). `--include-out-of-scope`
  NÃO os reativa; só `--allow-self-spawn`, PERIGOSO (bomba de fork, pode esgotar os processos do host): nunca num host compartilhado.
- Guarda dinâmica (`scripts/node-compat/guarded-run.ts`): todo comando da régua roda em grupo de processos próprio, morto
  inteiro no timeout e no fim; o binário compilado é amostrado a cada 500 ms (Linux: `/proc/*/cmdline`; macOS: `pgrep -f`) e,
  com mais de 40 cópias, todas morrem por pid, o binário é apagado e o teste falha como `fork-bomb`. Não cobre bomba mais rápida que
  a amostra entre uma amostra e outra, nem o runner morto por SIGKILL.
- `// Out of reach:` (interno sem API pública) é outra coisa: continua contando como falha no upstream.

- `port.ts`: `require` vira import de `native:*` (o loader do oráculo mapeia
  para `node:*`; o ts-native nunca cita `node:`); `__filename` vira
  `process.argv[1]` e `__dirname` o diretório dele; `return` no topo põe o
  corpo numa função chamada uma vez (o corpo CommonJS é uma função); teste
  irmão (`require('./test-x.js')`, `path.resolve(__dirname, 'test-x.js')`)
  aponta para o porte `.ts`; helpers do `test/common` que não podem ficar no
  `index.ts` (todo teste o compila) têm módulo próprio. `--force` sobrescreve
  ajuste manual: faça backup antes. Flag desconhecida aborta.
- `type-ports.ts`: anotações que o próprio TypeScript infere (pontos de
  chamada, tipo contextual, "infer from usage" sem `any`), `common.getKey/setKey`
  para chave computada, e `chunk: string` em listener de `'data'` depois de
  `setEncoding`. Só tipo: o Node apaga.
- Oráculo: `node <// Flags:> teste.ts` com `NODE_OPTIONS=--import=<loader>
  --experimental-strip-types --disable-warning=ExperimentalWarning` (o filho
  que o teste cria herda o loader; `--no-warnings` esconderia avisos que o
  teste lê do stderr). `TEST_SERIAL_ID=<worker>` dá a cada job seu
  `tests/node/.tmp.<n>`. O binário do ntsc recebe as `// Flags:` em
  `NODE_OPTIONS` (o runtime lê as que conhece).
- Teste que precisa de interno do Node sem API pública (`internal/*`,
  `_http_common`, handle do libuv, `process.binding`, `%`-funções do V8, `eval`
  no Strong) leva `// Out of reach:` no cabeçalho; conta como falha (o % é
  sobre o upstream) e o relatório o lista à parte (`outOfReach`).
- Relatórios: `out/node-compat/ported/report.json` (régua inteira) e
  `report-subset.json` (`--filter`/`--failing`).

Estado em 2026-10-02 (madrugada): http 277/383 na régua-16 (72%), net 67/150;
https 62, tls 219, http2 264 e dns 26 portados e validados no Node, sem
módulo no ntsc ainda.
