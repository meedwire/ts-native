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
