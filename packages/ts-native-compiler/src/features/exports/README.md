# exports: o programa visto por Swift e Kotlin

`compile <entrada> --artifact=shared --module=<Nome>` escreve, a partir do que a entrada exporta, o módulo que o outro lado importa. Não há nome em
texto, `dlsym` nem `external` para escrever: mudar a assinatura no TypeScript para a compilação de quem chama.

```ts
/** The sum of the prices. */
export function total(prices: number[]): number { … }     // cart.ts
```

```swift
import Cart                                               // --module=Cart
let sum = Cart.total([10, 20.5])
```

```kotlin
import com.example.Cart                                   // --module=com.example.Cart
val sum = Cart.total(doubleArrayOf(10.0, 20.5))
```

| sistema | o que sai ao lado da biblioteca | como se usa |
| --- | --- | --- |
| macOS | `<Nome>.swiftmodule` | `swiftc -I <pasta> main.swift <biblioteca>`; a biblioteca se procura por `@rpath` |
| Android | `<saída>.classes.jar` | o `.jar` entra no app com a biblioteca em `jniLibs`; o objeto faz o `loadLibrary` |

## Tipos

| TypeScript | Swift | Kotlin |
| --- | --- | --- |
| `number`, `f32`, `i32`, `u32` | `Double`, `Float`, `Int32`, `UInt32` | `Double`, `Float`, `Int`, `UInt` |
| `boolean` | `Bool` | `Boolean` |
| `string` | `String` | `String` |
| `Uint8Array` | `[UInt8]` | `ByteArray` |
| `number[]`, `string[]` | `[Double]`, `[String]` | `DoubleArray`, `List<String>` |
| `T \| null`, `T \| undefined`, `p?: T` | `T?`, com `nil` se faltar | `T?`, com `null` se faltar |

O que não tem forma do outro lado (objeto, callback, promessa, constante) continua no módulo, mas usá-lo para a compilação de quem chama e diz o motivo.

## Regras

- **Tudo é cópia.** Nada do heap do TypeScript sai, e nada do outro lado fica guardado: a memória de uma chamada acaba com ela.
- **Uma thread.** O primeiro uso roda o topo do programa, uma vez, e o programa passa a ser daquela thread. De outra, a chamada para: em Swift com
  `fatalError`, em Kotlin com `IllegalStateException`.
- **Exceção.** Em Swift, a função com `@throws` no comentário dela sai `throws`, e o erro é `ProgramError`; sem a marca, um erro que ninguém pegou escreve a
  mensagem e encerra o programa, como em qualquer programa do ts-native. Em Kotlin, onde não há exceção declarada, sai sempre `RuntimeException`.
- **Inteiro é inteiro.** Uma função que diz devolver `i32` e devolve `1.5` para com a mensagem, em vez de cortar.
- **Timers.** O módulo de Swift tem `waitForTimer`, `nil` se o programa não usa timers: quem tem o laço de eventos espera nele noutra thread.
- **`abi.c`.** O que a entrada, ou um módulo virtual de um pacote, já exporta com `abi.c` também aparece no módulo de Swift, com ponteiros e inteiros crus.
  É assim que o host de um framework deixa o `dlsym` sem o compilador conhecer o framework.

## Arquivos

| arquivo | papel |
| --- | --- |
| `read.ts` | o que a entrada exporta e o que dela tem forma do outro lado |
| `bridge.ts` | o lado do TypeScript: uma função de C por função exportada |
| `runtime/memory.ts` | textos, bytes e listas na memória emprestada pelo Swift; no Android isso é de `features/android/runtime` |
| `swift.ts`, `kotlin.ts` | o texto do módulo e a chamada ao compilador da linguagem |

## Medidas (2026-12-23)

Mac M: chamada de Swift com uma lista de dois números, 27 a 31 ns; 400 mil chamadas de cada tipo deixam 0 byte, menos `Uint8Array`, que deixa 32 bytes por
chamada (`KNOWN_ISSUES.md` §359). Emulador arm64, por chamada de Kotlin: booleano 103 ns, lista de números 956 ns, texto 2,5 µs, lista de textos 2,8 µs,
exceção 6,5 µs; 100 mil de cada deixam 0 KiB no heap de Java e no máximo 4 KiB no de C.

Testes: `exports.test.ts` (Swift) e, com um aparelho ou emulador,
`bun scripts/android/run-on-art.ts fixtures/checks/exports/total.ts --serial=<aparelho> --module=com.example.Total --main=fixtures/checks/exports/Total.kt`.
iOS não foi testado.
