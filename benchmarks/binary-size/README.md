# O tamanho do binário pelo que o programa importa

`bun benchmarks/binary-size/measure.ts` compila cada programa de `programs/` em `-O2` e imprime as duas tabelas (cerca de um minuto).

29/12/2026, Mac arm64, com outras tarefas na máquina:

| Programa (darwin arm64, -O2) | Binário |
| --- | ---: |
| `nothing` | 68 KB |
| `map` | 85 KB |
| `json` | 102 KB |
| `timers` | 134 KB |
| `threads` | 234 KB |
| `fetch` | 796 KB |
| `fs` | 1.4 MB |
| `http-server` | 2.7 MB |

| `console.log("olá")` | Tamanho | Início ao fim | Memória |
| --- | ---: | ---: | ---: |
| ts-native | 68 KB | 4.4 ms | 1.4 MB |
| `bun build --compile` | 139.5 MB | 18.2 ms | 8.4 MB |
| Node v22.22.2 | precisa do Node | 69.6 ms | 41.2 MB |

O tempo é a mediana de vinte execuções; a memória, a maior. O início inclui criar o processo, e a carga da máquina mexe nele: compare as linhas, não o valor.
O programa vazio já leva o coletor de memória e o `console`.

O que entrou se confere nos símbolos: `nm` não acha nenhum com `json` ou `http` em `nothing`; em `json` acha 72 de JSON e nenhum de HTTP.
