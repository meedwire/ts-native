# O que o `native-store` pesa e quanto custa cada operação

`bun benchmarks/native-store/measure.ts` compila os programas de `programs/` e o `cost.ts` em `-O2` e imprime as duas tabelas (cerca de um minuto).
`cost.ts` dá, de cada operação, a melhor de sete medições.
`ZUSTAND=<pasta do zustand 5>` roda também o mesmo `cost.ts` com a original, no Node.

29/12/2026, Mac arm64:

| Programa | Binário |
| --- | ---: |
| `by-hand`: um `Set` de ouvintes e `{ ...estado, ...mudança }` | 167 KB |
| `store`: o mesmo com `createStore` | 183 KB |
| `store-persist`: com `createStore` e `persist` | 896 KB |

O binário do macOS cresce em páginas de 16 KB: uma mudança pequena aparece como 0 ou como 16 KB.

O que ainda custa, e a causa: [`ACHADOS.md`](ACHADOS.md).

Os tempos estão em [`documentation/guide/state.md`](../../documentation/guide/state.md). A carga da máquina mexe neles: compare as linhas, não o valor.
