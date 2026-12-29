# O que ficou caro nas APIs de JavaScript e nos módulos `util`, `buffer` e `fs`

Medido em 2026-12-29, macOS arm64, `-O2`, Node 22.22.2. Nada aqui foi otimizado depois de medido. **Provado** quer dizer que uma medida ou os símbolos do binário mostram a causa;
**lido** quer dizer que o código mostra o trabalho a mais, sem medir quanto ele pesa; **hipótese** é palpite a conferir.

## Tempo

`bun benchmarks/js-apis/measure.ts` refaz as tabelas (uns dois minutos; `bun benchmarks/js-apis/measure.ts text` faz só uma). Nanossegundos por chamada, o melhor de sete.
A máquina estava com carga entre 10 e 12, então vale a ordem de grandeza, não a casa decimal. Entre colchetes, o que já existia antes destas APIs.

| `text.ts` (carga 10,0) | ts-native | Node |
| --- | ---: | ---: |
| [laço] | 5.1 | 2.0 |
| [charCodeAt ascii] | 14.2 | 5.6 |
| codePointAt ascii | 27.1 | 5.6 |
| [charCodeAt não-ascii] | 68.1 | 5.6 |
| codePointAt não-ascii | 94.4 | 4.7 |
| isWellFormed ascii | 11.3 | 4.8 |
| isWellFormed não-ascii | 226.7 | 729.7 |
| [a + b + c + d] | 282.3 | 2.7 |
| concat fixo | 282.2 | 36.7 |
| [join 4] | 206.2 | 99.3 |
| concat(...4) | 299.9 | 54.5 |
| [join 500] | 22312.8 | 8380.2 |
| concat(...500) | 22160.9 | 3422.3 |
| [template] | 255.4 | 3.7 |
| String.raw | 254.9 | 232.6 |
| [toFixed(3)] | 5155.2 | 177.2 |
| [String(n)] | 1097.0 | 151.1 |
| toLocaleString pt-BR | 1624.3 | 524.9 |
| toLocaleString R$ | 1972.7 | 32272.7 |
| toLocaleString inteiro | 522.6 | 358.5 |

| `object.ts` (carga 11,5) | ts-native | Node |
| --- | ---: | ---: |
| [=== número] | 1.1 | 1.3 |
| Object.is número | 1.1 | 1.3 |
| [=== texto] | 15.2 | 2.1 |
| Object.is texto | 16.1 | 5.5 |
| [k in o] | 31.1 | 17.1 |
| [Object.hasOwn] | 273.0 | 12.3 |
| hasOwnProperty | 53.7 | 10.2 |
| groupBy 1000 em 8 | 110438.3 | 39872.4 |
| groupBy 4000 em 500 | 1852475.7 | 228996.5 |
| structuredClone pequeno | 666.8 | 1016.6 |
| structuredClone 1000 | 300341.7 | 481318.7 |
| [{} e uma chave] | 547.1 | 1.0 |
| create(null) e uma chave | 461.4 | 34.2 |
| [instanceof] | 9.7 | 3.6 |
| getPrototypeOf classe | 23.3 | 21.8 |
| getPrototypeOf objeto | 48.6 | 22.9 |
| defineProperty | 49.7 | 145.1 |

| `freeze.ts` (carga 11,5) | ts-native | Node |
| --- | ---: | ---: |
| [objeto novo] | 1.5 | 1.7 |
| freeze objeto novo | 61.1 | 44.0 |
| escrita em campo | 12.3 | 1.5 |
| escrita em lista | 22.6 | 1.5 |

| `no-freeze.ts` (carga 11,6) | ts-native | Node |
| --- | ---: | ---: |
| [objeto novo] | 1.5 | 1.5 |
| escrita em campo | 3.6 | 1.5 |
| escrita em lista | 14.6 | 1.5 |

| O que custa | Onde está | Causa |
| --- | --- | --- |
| `a + b + c + d`, template e `concat` com quatro textos: 280 ns contra 3 a 37 | a soma de textos do emissor | **Melhorado** na soma e no template em 2026-12-29 (KNOWN_ISSUES §653): um texto só, 53% menos instruções com cinco pedaços. A hipótese estava certa. `concat` continua como estava |
| **Resolvido em 2026-12-29:** `toFixed(3)`: 5.155 ns contra 177 | `__ntsc_number_to_fixed` em `globals/runtime/number-methods.ts` | **Lido:** abre todos os dígitos exatos do número, em listas, antes de arredondar, seja qual for o tamanho dele. `toLocaleString` escapou disso com caminho próprio (`globals/runtime/number-locale.ts`) **Agora:** 52.136 para 1.681 instruções (KNOWN_ISSUES §639) |
| **Resolvido em 2026-12-29:** `String(n)`: 1.097 ns contra 151 | o texto de número fracionário | **Hipótese:** conta de precisão alta também em número curto **Agora:** 5.207 para 1.807 instruções (§639) |
| **Resolvido em 2026-12-29:** `Object.hasOwn`: 273 ns contra 12 | `__ntsc_object_has_own` em `globals/runtime/index.ts` | **Lido:** monta a lista de todas as chaves e procura nela, a cada pergunta. `hasOwnProperty`, que pergunta direto, leva 54 **Agora** usa o mesmo caminho dela: 1.187 para 554 instruções |
| `{}` e uma chave: 547 ns contra 1; 312 ns em 2026-12-29 | a chave que o tipo não declara (`objects/runtime/expando.ts`) | **Melhorado** (KNOWN_ISSUES §651). A hipótese da descrição só sua era falsa: o runtime corria fora da pista numérica |
| `groupBy` de 4.000 itens em 500 grupos: 1,85 ms contra 0,23; 1,27 contra 0,40 em 2026-12-29, com a máquina ocupada | `globals/runtime/group-by.ts` | **Melhorado** pela linha de cima: 35% menos instruções |
| escrita em campo num programa que chama `Object.freeze`: 12 ns contra 3,6 no programa que não chama | a pergunta antes de cada escrita (`globals/runtime/frozen.ts`) | **Provado:** `freeze.ts` e `no-freeze.ts` têm o mesmo laço |
| texto fora do ASCII, `codePointAt`: 94 ns contra 5 | `string/runtime/code-points.ts` e o `charCodeAt` do emissor | **Provado** que não é da API: `charCodeAt`, no mesmo texto, leva 68 |

## Tamanho

`bun benchmarks/js-apis/size.ts` compila o menor programa que usa cada nome e mostra os bytes do arquivo (uns três minutos; `… size.ts fs.` faz só os do `fs`).
O programa mínimo tem 81.424 bytes, com ou sem estas mudanças.

| Programa | Bytes | Causa |
| --- | ---: | --- |
| `process.env` | 677.648 | o runtime de `native:process` inteiro (`process/runtime/index.ts`: eventos, filhos, laço, fluxos de saída) |
| `styleText` | 730.720 | **Provado:** o arquivo só traz de fora `native:process`, por `__ntsc_process_env_value`, e a linha de cima mostra quanto isso pesa |
| `parseArgs` | 729.232 | a mesma, por `__ntsc_process_arguments` |
| `callbackify` | 698.064 | a mesma, por `__ntsc_process_queue_tick` |
| `deprecate` | 678.256 | a mesma, por `__ntsc_process_emit_warning` |
| `types` | 420.000 | **Provado** pelos símbolos (`nm -n`): as classes das listas de bytes, que `isUint8Array` cita (`value instanceof Uint8Array` em `util/runtime/types.ts`), e a tabela `ntsc_getprop_ic`, de 65.536 bytes |
| `isUtf8` | 435.312 | **Provado:** as mesmas classes. Quem chama `isUtf8` já tem uma lista de bytes, então quase nada disso é a mais |
| `atob` | 436.256 | **Lido:** as mesmas classes, porque `buffer/runtime/base64.ts` monta o resultado num `Uint8Array`; `EventTarget` não vem |
| `transcode` | 853.088 | o `Buffer` que ele devolve; só importar `Buffer` já leva 767.440 |
| `openSync` | 1.093.584 | não investigado: o que o núcleo do `fs` arrasta não foi separado em partes |
| `accessSync`, `realpathSync`, `mkdtempSync`, `readvSync`, `copyFileSync` | 1.076.672 a 1.095.536 | o mesmo núcleo do `fs` |
| `cpSync`, `opendirSync` | 1.165.744 e 1.167.440 | o núcleo mais a cópia ou a pasta aberta |
| `import * as fs`, um membro | 1.221.632 | traz só os membros que o programa cita |
| `import fs`, um nome antigo | 1.826.304 | o export padrão leva todo nome que ele já tinha, com os fluxos de leitura e escrita |
| `import fs`, um nome novo | 2.006.064 | leva todos os nomes |

- **O export padrão do `fs` ganhou 280 bytes de seções (provado).** São as três constantes `COPYFILE_*` de `fs/runtime/constants.ts`: sem elas, a soma volta a 1.696.476, a de antes. O arquivo ficou do mesmo
  tamanho, pelo arredondamento. Quem importa os nomes ou `* as fs` não paga. Para repetir: tire as três linhas, compile `import fs, readFileSync` do `size.ts` e some `size -m`.
- **Texto e variável não saem (provado).** Uma função que ninguém chama sai do binário; os textos e as variáveis do arquivo dela ficam. Por isso cada API mora em arquivo próprio. Quem quiser juntar arquivos de
  runtime precisa resolver isso antes, na retirada de código morto.
- **`Object.hasOwn` pesa 124 bytes a mais que na 0.0.3 (provado).** É a linha que responde `true` a `Object.hasOwn(lista, "length")` em `__ntsc_object_has_own`; antes a resposta era `false`, errada.

## Defeitos vistos no caminho, não corrigidos

- `console.log` corta o texto no primeiro byte zero.
- `"x" in valor`, com o valor sendo uma promessa guardada como `unknown`, derruba o programa (`emitHasPropertyHelper` em `llvm/emitter/runtime-core.ts`).
- `Object.hasOwn(mapa, "size")` responde `true` e `Object.hasOwn(função, "name")` responde `false`: o contrário do Node.
- `native:assert` compara `Map` e `Set` pelas listas internas, então a ordem de inserção conta; `isDeepStrictEqual` compara certo.
- Gerador assíncrono não compila num arquivo de runtime (`Unresolved identifier: __ntsc_async_generator_end`); o `for await` de `Dir` usa uma classe com `next` por isso.
- Ainda não existem: `fs/promises`, `atob` e `btoa` como globais, `Object.isFrozen` e `seal`, `Map.groupBy`, `toWellFormed`.
