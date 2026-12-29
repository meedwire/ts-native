# O que a frente do React mediu e não resolveu

macOS arm64, `-O2`, 2026-12-28 e 29, com a máquina dividida com outras sessões: os tempos variam com a carga; instruções, bytes e contagem de objetos, quase nada.
**Provado** é o que foi medido. **Hipótese** é o que eu acho que é a causa, sem prova.

Como repetir: `bun run cli.ts compile benchmarks/ui-hooks/limits/ui.tsx -O2 -o .cache/limits` e depois `.cache/limits`. O modo de uma peça só e o `leaves` estão no
[`README.md`](README.md).

## Na junção

`1782c2ce` (alocador, §603) não pode ficar sem `d479ec86` (sobra de listas e textos, §604). Só com o primeiro, a mesma página de 5.000 componentes aberta e fechada 32 vezes foi de
45 mil a 125 mil objetos vivos; com os dois, fica em 45 mil. **Provado** com `.cache/limits leaves` e com `fixtures/checks/native-gc/spare-room.ts`, que falha em 5 dos 10 casos no
commit de partida (`e5688794`) e passa em arm64 e x86_64.

## O que ainda custa

| Achado | Custo | Onde | Causa |
| --- | --- | --- | --- |
| Memória por componente | 1.515 bytes com `signal`, 2.160 com `useState`, 3.230 com cinco hooks | `ts-native-ui-react/src/instance.ts` (`Instance`), `hooks.ts` (`StateHook`), dono em `ts-native-ui/src/signals.ts` | Provado: 88 bytes de cabeçalho por objeto; dono, instância, estado e a função `set` são quatro objetos, 352 bytes vazios |
| `useMemo` sem mudança | 45 ns no hook e 50 no componente | `hooks.ts` (`useMemo`) e o código do componente | Provado: a lista de dependências é criada a cada execução. Hipótese: o compilador poderia não criar no heap uma lista que o hook só compara |
| `useCallback` sem mudança | 22 ns no hook e 130 no componente | `hooks.ts` (`useCallback`) e o código do componente | Provado: a lista e a função são criadas a cada execução |
| `useRef` sem mudança | 25 ns | `hooks.ts` (`useRef`), `instance.ts` (`nextHook`) | Dentro do limite |
| Binário | 214 KB a mais que a mesma tela com `signal` (9.184.520 contra 8.970.672) | 65 KB em `ts-native-ui-engine/src/box-tree/instances.ts` (`InstanceTree`, `InstanceComposer`), 41 em `_main`, 27 de dados, o resto nos hooks | Provado com `nm`. Hipótese: `_main` cresce porque cria na abertura um objeto por método de classe |
| Mudar os 1.000 de uma vez | 13 µs cada; 8 com `signal` no corpo, 3 no JSX, 2,4 no React original (sem layout nem desenho) | `instances.ts` (`runAgain`, `component`), `instance.ts` (`HookPage.run`) | Hipótese: cada componente é trocado sozinho na árvore, em vez de uma passada só |
| Montar um | 11 µs; 5 e 7 com `signal`, 42 no React original | `instances.ts` (`component`, `fill`), `instance.ts` (`HookPage.run`) | Hipótese: os objetos da linha da memória, mais o registro de quem continua |
| Um sinal lido no JSX por milhares de componentes | cresce ao quadrado: 4.000 levam 147 ms no Bun | `ts-native-ui/src/signals.ts`, na fila de calculados | Provado que cresce ao quadrado; não medido compilado. É do motor, não do React (§598) |

Os tempos de montar e mudar são a melhor de sete rodadas intercaladas, com a máquina ocupada: servem para comparar as colunas; o valor absoluto pede nova medida com ela livre.
Trocar uma de 1.000 linhas leva 8 µs (12 a 20 com carga, 60 no pior caso visto).

## O alocador (`runtime/gc/kernel.ts`), antes e depois

Contra o commit de partida, com `check:budget -- --ui` rodado nos dois. "Depois" é `1782c2ce` com `d479ec86`; em `work/ui`, inclui também os §601 e §602.

| Programa | Instruções antes | Depois | |
| --- | ---: | ---: | ---: |
| `work/classes` | 1.716.825.297 | 1.503.282.949 | -12,4% |
| `work/json-regexp` | 1.836.707.483 | 1.673.290.314 | -8,9% |
| `work/maps` | 1.243.714.133 | 1.168.153.079 | -6,1% |
| `work/strings` | 2.640.075.231 | 2.494.704.963 | -5,5% |
| `work/async` | 191.368.382 | 185.307.718 | -3,2% |
| `work/ui` | 106.396.490 | 103.353.185 | -2,9% |
| `work/arrays` | 2.505.882.489 | 2.504.797.822 | 0% |

O binário sem UI cresce de 272 a 320 bytes; o de UI diminui 15.872. A memória máxima varia de -3,7% a +1,3%.

**Sem prova:** Android, Windows, e um programa que roda por horas (se os blocos ficam picados). Nenhum teste automático segura o ganho de instruções.

## Outros

- A referência gravada do `check:budget` está velha: o commit de partida já passa do limite em 14 medidas, e a branch em 15. Não a regravei.
- `f<T>` usado como valor passa nos tipos e para ao compilar (§597, aberto).
- `Object.keys` de um objeto com chaves escondidas deixa sem preencher o fim da lista, no lugar delas: ali ainda pode sobrar um endereço velho. Lido no código
  (`llvm/emitter/runtime-core.ts`), não medido.
- Não rodaram `check:ui` nem `check:compiler` completos.
