# native:string

Responsabilidade:
- ativar o subset canônico de métodos em `string` via `import "native:string"`.

Fronteira:
- reescrever apenas `length` e o subset V1 de métodos suportados;
- manter semântica fora do subset bloqueada no strict checker.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.

Imports nomeados públicos também são aceitos em código de aplicativo/pacote:
`stringLength`, `stringCharCodeAt`, `stringSlice`, `stringFromCharCode`, `stringFromByte`, inclusive
aliases. São os mesmos wrappers TS já usados por features externas, sem import de
intrinsics `__ntsc_*_native`. Namespace/default imports e nomes fora da lista seguem
bloqueados. Canary: `native_string_public_exports`. `.byteLength` e `.byteAt()`
expõem UTF-8 para payloads. As posições dos helpers são em unidades UTF-16, e
`stringFromCharCode` devolve o caractere, não um byte; o byte cru é
`stringFromByte`, o par de `byteAt`.

`slice(start?, end?)` aplica ToIntegerOrInfinity aos índices antes da posição
relativa: ±0 e NaN tornam-se +0, frações truncam em direção a zero e infinitos
são limitados ao início/fim. Isso também vale para o caminho de um único byte,
que recebe índice inteiro +0. O Number original mantém seu sinal de zero.
Canário: `native_string_numeric_slice` (ASCII no domínio existente de índices).

A primitiva de corte (`__ntsc_string_slice_native`) anda em bytes e pede
argumentos numéricos finitos já limitados a `0 <= start <= end <= length`.
A conversão para o índice bruto aceita Numbers boxed, incluindo -0 e frações
truncadas, e conserva o fast path sem chamadas para tagged integers. Em LP64
usa a conversão canônica de inteiro seguro; em alvos de palavra de 32 bits,
o limite do heap é uint32 e usa a conversão canônica unsigned de palavra.
Bounds relativos/NaN/Infinity pertencem à API `slice`, que converte as posições
em unidades para bytes antes de chamá-la.

As primitivas `byteAt`/`stringCharCodeAt` aceitam índices integrais Number,
incluindo zero boxed com sinal negativo; a representação do Number não muda o
índice. Tagged integers conservam o caminho sem chamadas. O fallback normaliza
inteiros pela primitiva numérica canônica e prova -0 por igualdade numérica com
zero. Índices fracionários, NaN, infinitos e fora do range continuam devolvendo
NaN nesse perfil, sem aplicar truncamento geral de charCodeAt do ECMAScript.
O oracle de Node usa adapter explícito desse perfil inteiro (ASCII nos testes).

Receptor sem tipo (`any`/`unknown`, por exemplo estreitado por `Array.isArray`): a chamada de um
método de string vira `__ntsc_string_method_dynamic(receptor, nome, args)`, de `runtime/dynamic.ts`.
Ele é tecido só quando algum fonte tem essa chamada (`usesDynamicStringMethods`), e assim o
programa que só usa string tipada mantém o codegen canônico (KNOWN_ISSUES §225). Toda
`__ntsc_string_*_api` lança o TypeError do Node para receptor nulo (§229).

`codePointAt`, `concat` e `isWellFormed` seguem a mesma regra dos outros métodos (tipados e no receptor sem tipo). `String.raw` antes de um template é montado
pelo lowering com o texto cru; como função, com outro objeto, é recusado. `codePointAt` e
`isWellFormed` moram em `runtime/code-points.ts`, que só entra quando um fonte os chama (`MEMBER_RUNTIMES`, `unicode.test.ts`). Canário: `language_string_code_points` (+`_o2`), com metades soltas de emoji.

## Bytes e caracteres

O texto é guardado em UTF-8, com as duas contas na string: bytes e unidades UTF-16. São iguais só no texto ASCII, e aí toda operação usa a posição como byte.
Fora dele, `__ntsc_string_seek` acha o byte de uma posição a partir da última que achou no mesmo texto. Cortar um emoji ao meio dá uma metade marcada,
que se junta de novo na concatenação (KNOWN_ISSUES §260; limites em §433).

Os runtimes que tratam texto como bytes (protocolos, `Buffer`, cripto, memória nativa) usam só `byteLength`, `byteAt`,
`byteSlice`, `byteIndexOf` e `byteLastIndexOf`. Esses métodos são declarados em `packages/ts-native-types/string-bytes.d.ts`,
que entra também no programa dos runtimes (`STRING_BYTES_TYPES`, em `pipeline/features.ts`): sem a declaração, o que
`byteSlice` devolve seria `any`, e `.byteLength` dele leria `undefined`. `string-byte-lane.test.ts` confere a lista de
arquivos com o verificador de tipos. Texto que chega de outro runtime pelo import cru (`native:buffer`) é `any`: anote a
variável como `string`.

## `toLowerCase`, `normalize` e `localeCompare`

`toLowerCase`, `toUpperCase` e os dois `toLocale…` são de `runtime/case.ts`, que entra quando um fonte do programa ou de um runtime muda a caixa de um texto (`stringMemberRuntimes`), ou com
`runtime/dynamic.ts`. O texto ASCII não chega às tabelas; os outros passam por `case-raw.ts`, que as lê onde estão, sem nada no heap. Um texto escrito byte a byte termina em
`__ntsc_unicode_sealed`, que marca o que tem metade de um emoji.

`unicode.ts` lê a chamada dos outros e escolhe o runtime: `normalize.ts` (NFC e NFD), `normalize-compat.ts` (NFKC, NFKD ou forma que só se sabe em execução) ou
`collate.ts` (`localeCompare`). Só entra no programa o que ele usa, tabelas inclusive (`unicode.test.ts`). O que não daria a resposta do Node não compila:
outro idioma (o espanhol é de `features/intl`), idioma que só se sabe em execução, e opções que não sejam `sensitivity` e `numeric` escritas na chamada.

As tabelas (`unicode-*.ts`) são geradas por `bun run scripts/generate/gen-unicode-tables.ts`, sem baixar nada. A normalização e a caixa são medidas pelo JavaScript do
Bun e do Node, que têm de concordar em todo code point. Os pesos da ordem vêm do ICU do macOS (`scripts/generate/unicode-collation.ts`, só roda num Mac) e
são conferidos contra o `Intl.Collator` dos dois. Os formatos estão nos geradores; a leitura, em `packed.ts`, `canonical-raw.ts` e `collate-raw.ts`.

O trabalho com números fica em `packed.ts` e nos `*-raw.ts`, que são `"use raw"`: palavras da máquina, comparação sem sinal, divisão inteira. Em valores comuns o mesmo
código ocupava de duas a três vezes mais e levava o dobro do tempo. Lá não há número negativo nem fração.
