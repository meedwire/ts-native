# Proposta: falar com Swift, Kotlin e C como se fosse TypeScript

**Estado: os passos 1 a 3 estão feitos, e o 4 em parte (2026-12-23): `apple:` e `android:` chamam o sistema, o programa importa `.swift` e `.kt`, e `--module` escreve o módulo de Swift ou de Kotlin do que ele exporta. Do passo 4: `c:` chama o C, o Metal usa `apple:` e saíram `objc.ts` e `java.android.ts`. Falta tirar `@jni.*`: o host Android da UI ainda entra por ele (`ts-native-ui-engine/src/compiler-provider/program.ts`) e tem de passar antes para funções exportadas (`--module`).** As regras de hoje, onde mudaram em relação a este texto, estão nos
README de `features/apple`, `features/android`, `features/c`, `features/native-object` e `features/exports`.

## O problema

A ponte de hoje nasceu do JNI em C++: quem escreve procura a classe pelo nome, procura o método pelo nome, descreve os tipos em texto e só então
chama. Copiar o texto na área de transferência fica assim:

```ts
// macOS, hoje
sendV(board, selector("clearContents"));
sendU_PP(board, selector("setString:forType:"), nsText(text), nsText(PLAIN));

// Android, hoje
const clip = java.ofClass(CLIP, "newPlainText", `(Ljava/lang/CharSequence;Ljava/lang/CharSequence;)L${CLIP};`, [java.name(""), java.text(text)]);
java.run(board(java), "setPrimaryClip", `(L${CLIP};)V`, [clip]);
```

O que há de errado, além da aparência:

- **Não é seguro.** Todo objeto é um número. Trocar dois argumentos, errar uma letra do método ou da assinatura compila e quebra no aparelho.
- **Repete.** Há uma declaração de `objc_msgSend` para cada combinação de tipos, e o adaptador do Objective-C existe duas vezes: em
  `native-app/src/objc.ts` e em `native-webgpu/src/metal/objc.ts`.
- **Custa à toa.** No Android, cada chamada procura de novo a classe e o método pelo nome.
- **O caminho de volta é cego.** O Swift acha as funções do app com `dlsym`, sem ninguém conferir a assinatura.

## A ideia

O sistema já publica os tipos de tudo. O compilador lê de lá, e quem escreve importa e usa:

```ts
import { NSPasteboard } from "apple:AppKit";

const board = NSPasteboard.generalPasteboard;
board.clearContents();
board.setStringForType(text, "public.utf8-plain-text");
```

```ts
import { ClipData, ClipboardManager } from "android:android.content";
import { activity } from "android:app";

const board = activity.getSystemService(ClipboardManager);
board.setPrimaryClip(ClipData.newPlainText("", text));
```

```ts
import { getpid } from "c:unistd.h";
```

Sem assinatura em texto, sem ponteiro, sem declarar função. Nome errado, argumento trocado e `null` esquecido viram erro de compilação, e o editor
completa os nomes.

### Código nativo seu

Quando a API só existe em Swift puro (StoreKit 2, SwiftUI) ou já há código pronto, o arquivo mora ao lado e é importado:

```swift
// battery.swift
@objc public class Battery: NSObject {
  @objc public static func level() -> Double { ... }
}
```

```ts
import { Battery } from "./battery.swift";
const level = Battery.level();
```

Com Kotlin é igual: `import { Battery } from "./Battery.kt"`. A CLI compila o arquivo junto com o app.

### O caminho de volta

Um projeto Swift ou Kotlin que usa ts-native recebe um módulo da linguagem dele, gerado do que o arquivo de entrada exporta:

```ts
// total.ts
export function total(prices: number[]): number { ... }
```

```swift
import Total
let sum = Total.total([10, 20])
```

Se o TypeScript mudar a assinatura, o projeto Swift não compila. Isso substitui `dlsym` no Swift e os decorators `@jni.*` no Kotlin.

## Regras

| Assunto | Regra |
| --- | --- |
| Nome do método Objective-C | as partes se juntam: `setString:forType:` vira `setStringForType(a, b)` |
| Texto, booleano, número, bytes | convertidos: `string`, `boolean`, `number`, `Uint8Array` |
| Inteiro de 64 bits | `number`; o que passa de 2^53 lança `RangeError` (o ts-native não tem literal `bigint`) |
| Pode ser nulo | `T \| null`; sem a informação no cabeçalho, também `T \| null` |
| Outro objeto | um tipo opaco da sua classe; não é número e não se converte por cast |
| Exceção do Java, `NSError` | vira `throw` com a mensagem do sistema |
| Bloco, `Runnable`, interface de um método | uma função TypeScript |
| Sistema errado | importar `apple:` num alvo Android é erro de compilação; cada sistema continua no seu `.macos.ts`, `.android.ts` |

## De onde vêm os tipos

Conferido nesta máquina em 2026-12-23:

- **Objective-C e C:** `clang -ast-dump=json`, que vem com o Xcode. Para `NSPasteboard` saem os métodos com tipos e nulidade, em 4 s com a máquina ocupada.
- **Java e Kotlin:** os `.class` do `android.jar`. O descritor JNI de cada método está lá, pronto.
- **O seu `.swift`:** o `swiftc` gera um cabeçalho Objective-C, lido pelo mesmo leitor. **O seu `.kt`:** vira `.class`, idem.

São dois leitores, um para a família C e um para a JVM. O resultado fica em cache por versão do SDK e vira `.d.ts` para o editor.

## No compilador

Cada leitor é uma feature (`features/apple`, `features/android`) na sua pasta. A chamada vira instrução direta: seletor, classe e método são
resolvidos uma vez e guardados. `native:ffi` e `native:mem` continuam como a camada de baixo, para quem precisa de ponteiro (GPU, por exemplo).

## O que era dúvida

1. **Tempo de vida do objeto.** Provado: variável local é solta no fim do bloco; guardada, vive enquanto alguém a alcançar (`features/native-object`).
2. **Tamanho dos tipos.** Medido: a compilação gera só o que o programa nomeia. No editor, `ts-native types` escreve as classes importadas inteiras: cerca de
   1 s a mais de `tsc` e 80 MB.
3. **Delegates**, em que o sistema chama métodos de uma classe TypeScript. Feito: `X.implement({ ... })`, nos dois sistemas; bloco e interface de um método recebem a função direto.
4. **Windows.** COM e Win32 não têm fonte de tipos conferida ainda. Seguem por `native-win32`.

## Ordem

| Passo | Entrega | Só segue se |
| --- | --- | --- |
| 1 | `apple:` e `android:` chamando o sistema, com tempo de vida; `native-app` reescrito com eles | os testes de hoje passam, nenhum objeto vaza em 100 mil chamadas, e a chamada não fica mais lenta que a atual |
| 2 | importar `.swift` e `.kt` do projeto | um exemplo nos dois sistemas |
| 3 | módulo Swift/Kotlin gerado do TypeScript; o host do macOS deixa o `dlsym` | app de exemplo e TOTP iguais |
| 4 | `c:`; o Metal passa para `apple:`; saem `objc.ts`, `java.android.ts` e `@jni.*` | custo por quadro igual no macOS |
