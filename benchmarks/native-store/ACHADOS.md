# O que o `native-store` ainda custa

Medido em 29/12/2026, Mac arm64, `-O2`, estado de 4 campos. Nada aqui está resolvido.

**Como repetir as instruções:** `bun cli.ts compile benchmarks/native-store/operation.ts -o <saída> -O2`, depois `/usr/bin/time -l <saída> set 100000` e o mesmo com `600000`; a diferença dividida
por 500000 é uma operação. Não depende da carga da máquina. **Tamanho, tempo e memória, e a original no Node:** `ZUSTAND=<pasta> bun benchmarks/native-store/measure.ts`.

| Achado | Custa | Onde | Causa |
| --- | --- | --- | --- |
| `shallow` de 4 campos | 6800 instruções, 1550 ciclos (~484 ns); a meta era 300 ns | `sameFields`, `packages/native-store/src/shallow.ts`; `__ntsc_object_list`, `features/globals/runtime/index.ts` | **provada**: 45% são oito reservas de memória, das quatro listas de `Object.keys` e `Object.values` (cabeçalho e dados), que morrem na função. O compilador não tem lista na pilha |
| `setState({ n })` | 1682 instruções, 378 ciclos (~118 ns); no mesmo turno, 124 ns contra 118 da original no Node | `setState`, `packages/native-store/src/index.ts`; `__ntsc_object_spread_open` | **provada**: a cópia genérica sozinha são 1419 instruções, contra 424 do literal com os campos escritos. **Hipótese**: o resto é o objeto `{ n }` de quem chama e a chamada por valor |
| avisar inscritos | 335 instruções, 47 ciclos (~15 ns) cada; 23 µs por 1000 contra 11 da original | `tell`, `packages/native-store/src/index.ts`; `Set.prototype.forEach` | **provada**: `for...of` custa mais (599), porque o iterador procura o próximo três vezes. **Hipótese**: no `forEach` pesam as duas chamadas por valor, a dele e a do inscrito, e a closure de `tell` |
| `setState` do mesmo estado | 44 ns contra 7 da original | `setState`, `isSame` de `packages/native-store/src/same.ts` | **hipótese**: chamada por valor da função de quem chama; não foi perfilado |
| inscrever e cancelar, com 1000 | 348 ns contra 69 da original | `subscribe`, `packages/native-store/src/index.ts`; `Set` | **hipótese**: `add` e `delete` do `Set` e a closure do cancelamento; não foi perfilado |
| `createStore` no binário | uma página de 16 KB acima do escrito à mão (183 contra 167 KB) | `benchmarks/native-store/programs/store.ts` | resolvido; mas o escrito à mão subiu 18 KB, linha de baixo |
| copiar ou listar objeto pela forma | até 18 KB por programa; `check:budget`: `http-server` de 3468336 para 3485776 bytes, 0,503% com limite de 0,5% | `__ntsc_copy_*` e `__ntsc_list_*`, `features/globals/runtime/index.ts`; `llvm/emitter/numeric/plan.ts` | **provada** (`nm`): 27 KB são as versões `__value`, que cada função da pista numérica guarda para o argumento que ela não aceita. Servem ao endereço marcado do Android |
| `persist` no binário | 199 KB (382 contra 183) | `packages/native-store/src/persist.ts` | **hipótese**: JSON, `Promise`, decimais e `Date`, trazidos por ele; não foi separado por parte |

- Memória: nenhum byte por `setState` depois da coleta (18,5 MB de pico em 1 e em 20 milhões).
- `check:budget` tem 13 linhas acima do limite; são as mesmas 13 sem esta frente. A referência está velha, e não foi regravada.
- `create()` com hooks no binário: não foi medido.

## `persist` não confere o tipo do que foi gravado (`KNOWN_ISSUES.md` §615)

**Provado**, compilado: `{"s":5}` onde o tipo diz `string` encerra o processo (139) ao usar o texto; `{"n":"texto"}`, `{"n":null}`, `{"list":["a"]}` dão `NaN` calado. `JSON.parse<X>` com `X`
escrito recusa certo. Já dá para conferir, com um `storage` de quem chama: `fixtures/checks/native-store/persist_wrong_type.ts`. Falta conferir sem que o app mude nada.

### A proposta, não feita: a biblioteca genérica recebe a forma do tipo (`Shape<T>`)

O `JsonReader<T>` da branch do axios faz a mesma coisa; só um dos dois deve entrar. Fica aqui para comparar.

- `native:json` ganha `Shape<T>` (opaco) e `mismatch<T>(value: unknown, shape: Shape<T>): string`, vazio ou o caminho do primeiro campo que não bate.
- Quando uma chamada omite um parâmetro opcional declarado `Shape<X>`, e `X` é concreto ali, o compilador o preenche. Quem escreve o app não muda nada:
  `persist<T, ...>(create, options, shape?: Shape<T>)`, e `create<Bears>()(persist(..., { name: "bears" }))` recebe a forma de `Bears`.
- Em `create<T>()(persist(...))` o `T` do `persist` é o do app; o de `createJSONStorage` é `unknown`. A conferência tem que ser no `merge` padrão do `persist`.
- A forma é uma constante de texto por tipo, com um conferidor só. Quem não importa `Shape` não paga nada. Com `X` ainda genérico fica `undefined`, e a biblioteca do meio repassa.
- A forma tem que aceitar o que um estado tem e o JSON não: ação, `Map` com `reviver`, união de objetos.
- Descartado: conferir contra o estado inicial (não sabe o que cabe num `null`, num opcional ou numa lista vazia); conferir na cópia (só vê o primeiro nível e atrasa todo mundo); pedir a forma ao app.
