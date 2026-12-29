# native-query contra o @tanstack/query-core

O mesmo arquivo roda nas duas. Nenhum pedido sai da máquina. O que ficou por resolver, com a causa e como repetir: [ACHADOS.md](ACHADOS.md).

```bash
bun run cli.ts compile benchmarks/native-query/cost.ts -o out/cost -O2 && ./out/cost
node --import ./scripts/node-compat/register-native.mjs --experimental-transform-types --no-warnings benchmarks/native-query/cost.ts
QUERY_CORE=<node_modules/@tanstack/query-core> node --experimental-transform-types --no-warnings --import ./benchmarks/native-query/original.mjs benchmarks/native-query/cost.ts
```

"Agora, nativo" é de 29/12/2026, com o Mac livre. As outras colunas são de 28/12, com a máquina muito carregada (carga 36 a 70), e por isso saem mais altas: não compare a razão. "Antes" é o
primeiro núcleo, medido no mesmo dia em outra hora. A última coluna é o mesmo código nosso no Node.

| Operação | Antes, nativo | Agora, nativo | Original, Node 22 | Nosso, Node 22 |
| --- | ---: | ---: | ---: | ---: |
| buscar 1.000 consultas, cada | 55 a 68 µs | 12,5 µs | 13 µs | 5,0 µs |
| `getQueryData` | 10 a 21 µs | 0,84 µs | 2,0 µs | 0,32 µs |
| `setQueryData`, valor igual | 23 a 31 µs | 2,8 µs | 3,5 µs | 0,71 µs |
| invalidar 1.000 que ninguém mostra, cada | 2,0 a 2,8 µs | 0,15 µs | 0,14 µs | 0,08 µs |
| achar uma de 1.000 pela chave inteira | não medido | 0,96 µs | 509 µs | 0,30 µs |
| achar uma de 1.000 por parte da chave | 16.500 µs | 158 µs | 92 µs | não medido de novo |
| invalidar e buscar de novo 1.000 na tela, cada | 185 µs | 16,5 µs | 8,3 µs | 5,4 µs |
| abrir e largar a tela de uma consulta | 85 µs | 5,8 µs | 4,0 µs | 1,9 µs |
| `mutate` | 109 µs | 13,5 µs | 3,7 µs | 3,3 µs |

## Por que o nativo ainda perde do Node

O nosso código ganha da original no Node em todas as linhas menos uma, e o mesmo código compilado levava de 3 a 8 vezes mais na medida de 28/12, com a mesma carga nas duas. A diferença está no que o binário paga por objeto,
medido em instruções por operação, que não mudam com a carga da máquina (em 28/12, antes das otimizações de objeto e de JSON da 0.0.4):

| Operação, em `-O2` | Instruções |
| --- | ---: |
| criar um objeto de dois campos | 480 |
| criar uma lista de um número | 660 |
| `Object.keys` / `Object.values` de um objeto de dois campos | 1.920 / 2.370 |
| fazer a chave `["products", { id, locale }]` | 1.380 |
| `getQueryData`, chave com objeto / só textos e números | 9.800 / 3.600 |
| `setQueryData` igual | 33.600 |
| abrir e largar uma tela | 50.400 |
| buscar / `mutate` / invalidar na tela | 147.000 / 125.000 / 160.000 |

- **Uma chave com objeto** não chega a 0,3 µs: fazer a chave, `Object.keys`, `Object.values` e uma busca em `Map` por número (1.040) somam 6.700 instruções antes de qualquer trabalho nosso.
- **Buscar, mutar e invalidar na tela**: na amostra do `mutate`, perto de metade do tempo é o coletor passando de novo pelos objetos vivos. O custo cresce com o que se aloca e com o que já está vivo.
- O que mudaria isso é a alocação e a coleta do runtime, não a biblioteca.

## Memória

`memory.ts` mostra e larga 1.000 consultas e 100 mutações, dez vezes, e força a coleta. Bytes vivos:

| Momento | Bytes |
| --- | ---: |
| antes da primeira consulta | 136.944 |
| 1.000 consultas na tela, cada uma com o observador | 6.903.568 (6,8 KB cada) |
| depois da primeira limpeza | 865.872 |
| depois da décima | 866.592 |

Não sobra consulta, mutação nem temporizador. O que fica é fixo, não cresce com as rodadas.

## Tamanho

| Programa | Bytes em `-O2` |
| --- | ---: |
| `size-without.ts` | 297.648 |
| `size-with.ts` | 1.855.488 (era 2.010.032) |

São 1.558 KB a mais. Em `-O0`, tirando do runtime um import de cada vez, o mesmo programa cai de 1.844 KB para 1.626 KB sem `process` e para 1.417 KB sem `native:errors` também: 426 KB
vêm só de usar `AbortController`, cujo `EventTarget` importa os dois por dois avisos e a mensagem de um argumento errado. O resto não foi separado.
Quem não importa o pacote tem o mesmo binário, byte a byte.

## Os hooks

`hooks/cost.tsx`, em `-O2`: abre uma página sem janela com 1.000 componentes, cada um com um texto, e muda todos. Menor de oito voltas, na melhor de quatro execuções, com a máquina carregada.

| Cada componente | Abrir | Mudar todos |
| --- | ---: | ---: |
| sem hook | 2 µs | |
| `useState` | 5 µs | |
| `useSyncExternalStore`, um valor para todos | 8 µs | 70 µs |
| `useQuery`, uma consulta para todos | 34 µs | 106 µs |
| `useQuery`, uma consulta de cada | 45 µs | |

Depois das 48.000 vezes que os componentes rodaram, sobram 0 consultas e 0,3 MB.

`hooks/size-with.tsx` contra `hooks/size-without.tsx`, uma página que já tem os hooks do React: 10.293 KB contra 8.903 KB, 1.390 KB a mais.
