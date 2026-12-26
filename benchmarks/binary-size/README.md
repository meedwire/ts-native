# O tamanho do binário pelo que o programa importa

`bun benchmarks/binary-size/measure.ts` compila cada programa de `programs/` em `-O2` e imprime as duas tabelas (cerca de um minuto).

25/12/2026, Mac arm64, com outras tarefas na máquina:

| Programa (darwin arm64, -O2) | Binário |
| --- | ---: |
| `nothing` | 81 KB |
| `map` | 101 KB |
| `json` | 140 KB |
| `timers` | 176 KB |
| `threads` | 306 KB |
| `fetch` | 923 KB |
| `fs` | 1.7 MB |
| `http-server` | 3.2 MB |

| `console.log("olá")` | Tamanho | Início ao fim | Memória |
| --- | ---: | ---: | ---: |
| ts-native | 81 KB | 7.2 ms | 1.4 MB |
| `bun build --compile` | 139.5 MB | 41.9 ms | 8.4 MB |
| Node v22.22.2 | precisa do Node | 92.2 ms | 41.0 MB |

O tempo é a mediana de vinte execuções; a memória, a maior. O início inclui criar o processo, e a carga da máquina mexe nele: compare as linhas, não o valor.
O programa vazio já leva o coletor de memória e o `console`.

O que entrou se confere nos símbolos: `nm` não acha nenhum com `json` ou `http` em `nothing`; em `json` acha 72 de JSON e nenhum de HTTP.
