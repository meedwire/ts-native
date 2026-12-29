# O que foi medido e não foi resolvido

28 e 29/12/2026, Mac arm64. Tamanho, bytes vivos e instruções não dependem da carga. **Os tempos foram tirados com o Mac muito carregado: refazer antes de decidir por eles.**
As tabelas completas e os comandos estão no [README](README.md). "Provado" é o que uma troca de cada vez mostrou; o resto está marcado como hipótese.

## 1. `AbortController` traz `process` e `native:errors`

- **Onde.** `packages/ts-native-compiler/src/features/events/runtime/event-target.ts`, imports das linhas 12 e 13. `process` serve a duas chamadas: `__ntsc_process_queue_tick` (erro lançado por um
  ouvinte, linha 243) e `__ntsc_process_emit_warning` (ouvintes demais, linha 461). `native:errors` serve a `__ntsc_errors_invalid_arg_type`.
- **Custa**, em `-O0`:

| Programa | Como está | Sem `process` | Sem `process` e sem `native:errors` |
| --- | ---: | ---: | ---: |
| `size-with.ts` | 1.843.928 | 1.626.448 | 1.417.440 |
| só `new AbortController()` e `abort()` (vazio: 83.800) | 860.792 | 638.600 | 343.144 |

- **Repetir.** Numa cópia, tirar os imports e trocar as três funções por `throw error`, nada e `new TypeError(nome)`; compilar `size-with.ts` com `-O0`.
- **Causa: provada** para os dois imports. A economia é o teto: a troca perde o aviso e parte da mensagem. **Não medido** em `-O2`.
- **Hipótese:** o que `native:errors` arrasta. O arquivo é pequeno e só importa `native:ts`, e mesmo assim pesa 209 KB. `fetch` deve ganhar também (não medido).

## 2. O resto do tamanho

- **Custa.** `size-with.ts` menos `size-without.ts`, em `-O2`: 1.855.488 − 297.648 = 1.557.840 bytes. Nos hooks: 10.292.648 − 8.903.120 = 1.389.528.
- **Causa: desconhecida** além do item 1. Não foi separado quanto é o pacote e quanto é biblioteca padrão.
- **Provado:** quem não importa o pacote tem o mesmo binário, byte a byte.

## 3. Os 7 MB depois da limpeza

- **Não era vazamento da biblioteca: provado.** Era a lista `stops`, do próprio `memory.ts` (função da volta, linha 15). Esvaziada no fim (linha 29), os bytes vivos vão de 6.903.568 com 1.000
  consultas na tela para 865.872 depois da limpeza, e 866.592 depois da décima volta.
- **Hipótese:** quem segurava a lista era o quadro da função `async` que já terminou. Se for isso, vale para qualquer programa: o último `await` prende os locais da função. Não foi isolado.
- **Sobram** 0,73 MB acima dos 136.944 bytes do início. Não crescem com as voltas; o que são não foi separado.
- **Nos hooks**, `hooks/cost.tsx` termina com 0 consultas e 0,30 a 0,40 MB. Se esse resto cresce com mais voltas: não medido.
- **Repetir.** `memory.ts` e `hooks/cost.tsx`, em `-O2`.

## 4. Muitos componentes mudando no mesmo quadro

- **Custa**, 1.000 componentes, cada: 106 µs com `useQuery` numa consulta só, 70 µs com `useSyncExternalStore`; abrir custa 34 e 8.
- **Onde.** `Tree.replace`, em `packages/ts-native-ui-engine/src/box-tree/tree.ts`: crescia ao quadrado. **A sessão do React já corrigiu** (`10cdd47b`, `claude/apis-react-c3e14d`, §596 de lá).
  Esta branch não tem a correção, e estes números são de antes dela.
- **Resta**, segundo aquela sessão: um sinal lido direto no JSX por milhares de componentes ainda cresce ao quadrado (fila de calculados de `signals.ts`). Não medido aqui.
- **Repetir.** `hooks/cost.tsx`, linhas "all changed", depois da junção.

## 5. Por que o nativo perde do mesmo código no Node

- **Custa**, em instruções por operação, `-O2`: objeto de dois campos 480, lista de um número 660, texto novo 1.500, `Object.keys` 1.920, `Object.values` 2.370, `Map.get` por número 1.040.
  `getQueryData` com objeto na chave 9.800, `setQueryData` igual 33.600, `mutate` 125.000, buscar 147.000, invalidar na tela 160.000.
- **Onde.** Na biblioteca, `KeyMap.find` e `hashOf` (`packages/native-query/src/key.ts`). No runtime, a alocação e a coleta.
- **Provado:** o mesmo código no Node é de 3 a 8 vezes mais rápido e ganha da original em tudo, menos no item 6.
- **Hipótese apoiada em amostra:** perto de metade do `mutate` é a coleta passando de novo pelos objetos vivos. Não foi feito teste com o coletor desligado.
- **Repetir.** `cost.ts`; o tempo por `sample` no binário.

## 6. Achar por parte da chave (RESOLVIDO em 29/12)

- A busca compara com as partes que o `KeyMap` já guarda (`KeyStart`, em `key.ts`), sem `Object.keys` nem `Object.values` por consulta. Em instruções por mil consultas, `-O2`:
  por parte de um objeto 5.211 mil → 1.870 mil; só pelo nome, 822 mil → 750 mil; nome que ninguém tem, 703 mil → 615 mil. Tempo com o Mac livre, em 29/12: 158 µs por parte de um objeto (os 80 µs anotados antes não se repetiram, nem com o código daquele dia).
- `key.test.ts` compara 12 mil buscas ao acaso com `partialMatchKey`. O que segue é o registro de antes.

- **Custa.** 1.266 µs para achar uma de 1.000; a original no Node leva 92, e o nosso código no Node, 165.
- **Onde.** `QueryCache.findAll` e `matchQuery` (`query-cache.ts`, `filters.ts`), que chamam `partialMatchKey` (`key.ts`) em cada consulta.
- **Causa: provada** a volta por todas (por parte da chave não há índice). **Hipótese:** comparar com as partes que o `KeyMap` já guarda evitaria `Object.keys` e `Object.values` por consulta.

## 7. Um objeto inteiro que troca de tipo ainda lê `undefined`

- **O que é.** Defeito, não custo: `const b: { item: Plain } = holder`, com `holder: { item: Tracked }`, em que `Tracked` tem getter e `Plain` declara campo. O compilador não acusa.
- **Onde.** `compareInside`, em `packages/ts-native-compiler/src/parser/accessor-field-divergence.ts`: olha listas, promessas, mapas e funções, não as propriedades de um objeto. KNOWN_ISSUES §628.
- **Causa: provada** pela leitura da checagem; esta forma **não foi compilada**.

## Não rodado

`check:compiler` e `check:ui` completos; os hooks sobre a ponta da branch do React (só sobre `8fe3198d` e `0c65d470`).
