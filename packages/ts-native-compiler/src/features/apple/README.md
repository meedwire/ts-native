# apple:

`import { NSPasteboard } from "apple:AppKit"`: as classes, constantes e funções C de um framework do SDK, com os tipos que a Apple publica. Só para macOS e
iOS; noutro alvo é erro de compilação.

## Como funciona

1. `sdk.ts` lê os cabeçalhos do framework com `clang -ast-dump=json` (vem com o Xcode) e guarda um índice pequeno por versão do SDK, em
   `$TS_NATIVE_CACHE` ou `~/Library/Caches/ts-native`. A primeira leitura leva segundos; as outras, milissegundos.
2. `generate.ts` escreve TypeScript só com o que o programa nomeia: a classe entra se foi citada, e o membro se o nome dele aparece no programa. Cada
   chamada vira um `objc_msgSend` com a assinatura certa; classe e seletor são procurados uma vez.
3. `pipeline/system-modules.ts` põe o resultado no programa como fonte virtual. Dali em diante é TypeScript comum, conferido e compilado como o resto.

`types.ts` diz como cada tipo atravessa; `runtime/apple.ts` é o que as chamadas usam.

## Regras

| Assunto | Regra |
| --- | --- |
| Nome | as partes do seletor se juntam: `setString:forType:` é `setStringForType(a, b)` |
| Módulo | o framework, `apple:AppKit`; o que não tem cabeçalho com tudo, ou um cabeçalho que o framework deixa de fora, vai pelo caminho do `#import`: `apple:IOKit/ps/IOPSKeys` |
| Constante de texto | `NSRunLoopCommonModes` é um `string`; ao voltar ao sistema vai o mesmo objeto que ele tem, porque há quem compare o endereço e não o texto |
| `#define` | de texto ou de número é constante: `kIOPSCurrentCapacityKey` é `"Current Capacity"` |
| Propriedade | leitura e escrita pelo nome: `board.changeCount` |
| `init…` | método estático que devolve o objeto pronto: `NSURL.initWithString(...)`; `new` sem argumento é `X.new()` |
| Texto, bytes, booleano, número, lista | `string`, `Uint8Array`, `boolean`, `number`, `T[]`: são copiados |
| Parâmetro `id` | aceita um objeto, um texto ou bytes. O que volta como `id` é objeto: `NSString.cast(x)?.nativeValue` dá o texto |
| `SEL` sozinho | o nome do método, um `string`: `canPerformAction: (action) => action === "copy:"`; com o objeto ao lado, é uma função (abaixo) |
| Classe de um objeto | `NSURL.cast(x)` devolve `NSURL` ou `null`, perguntando ao sistema |
| Pode ser nulo | `T \| null`, também quando o cabeçalho não diz |
| `NSError **` | sai da assinatura; o erro vira exceção com a mensagem do sistema |
| Inteiro | `number`; fora da faixa, ou com fração, lança `RangeError` |
| Inteiro de 64 bits | `number`. O que passa de 2^53 lança `RangeError`; nunca perde casas em silêncio |
| Tempo de vida | `features/native-object`: o bloco que criou devolve; `x.nativeRelease()` devolve antes, e usar `x` depois lança `Error` |
| Estrutura (`CGRect`, `NSRange`, `MTLSize`) | objeto comum com os campos do cabeçalho, copiado na ida e na volta |
| Ponteiro | `ptr` de `native:ffi`: endereço cru, e quem chama responde pela memória |
| Objeto que o host entrega | `NSView.fromPointer(address)` confere a classe e segura o objeto; `x.nativeReference` é o endereço |
| Muitas chamadas seguidas | `autoreleasepool(() => { ... })`, de `apple:Foundation`: uma reserva de temporários para todas, como no Swift |

## Quando o sistema chama o programa

```ts
list.sortUsingComparator((a, b) => byName(a, b));                            // bloco
parser.delegate = NSXMLParserDelegate.implement({ parserFoundCharacters: (_parser, text) => { ... } });   // protocolo
picker.onAction(() => { ... });                                              // ação de um controle
```

- **Bloco** é uma função, com os tipos do cabeçalho, também quando o sistema dá um para o programa chamar (`completionHandler`).
- **Protocolo:** `X.implement({ ... })` devolve o objeto que responde por ele. O que o cabeçalho põe depois de `@optional` é opcional, e
  `respondsToSelector:` só diz sim para o que foi dado.
- **Propriedade de um protocolo:** são duas funções, a de ler com o nome dela e a de escrever com `set`: `{ delegate: () => x, setDelegate: (value) => { ... } }`.
- **Classe do sistema com métodos do programa:** `UIView.implement({ layoutSubviews: (base) => { base(); ... } })` devolve um objeto de uma subclasse, feito com
  `init`. O último argumento, `base`, chama o método que o sistema tinha ali: é o `super`. O que não foi dado fica como o sistema tem, e enquanto o objeto é
  feito ou se desfaz só o sistema responde. Vale o que a classe, as de cima e os protocolos dela declaram.
- **Classe com um protocolo a mais:** `UIView.implement({ ... }, UITextInput.conform({ ... }))`; `UITextInput.cast(view)` a vê como o protocolo.
- **Alvo e seletor** (`target:selector:`, `target:action:`) são uma função: `CADisplayLink.displayLinkWithTargetSelector(() => { ... })`. Quem o sistema criou, ou
  quem recebeu a chamada, segura a função.
- **`onAction`** existe nas classes com `target` e `action`; no iOS, `UIAction.actionWithHandler`.
- **Quem segura:** quase nenhum `delegate` é seguro pelo dono. Um feito com `implement` fica preso ao objeto que o recebeu, e some com ele.
- **Thread:** a função roda sempre na thread do programa. Sem resposta, a chamada de outra thread vai para a fila principal com os objetos seguros até lá.
  Uma que precisa de resposta, ou que traz um endereço de memória, não pode esperar: o programa para dizendo qual foi.
- Erro que a função não trata para o programa com a mensagem: uma exceção não atravessa o Objective-C.

`runtime/called.ts` é o que o sistema chama, em qualquer thread, sem criar valor nenhum; `runtime/listener.ts` guarda a função e a chama na thread certa.

## Um `.swift` do projeto

`import { Battery } from "./battery.swift"` traz as classes que o arquivo marca com `@objc public`, com as mesmas regras acima. `swift.ts` compila todos os
`.swift` importados num módulo só com o `swiftc`, lê o cabeçalho Objective-C que ele gera com o leitor do SDK e liga o objeto ao programa.

- `init(name:)` é `Battery.initWithName(...)`, sem nulo quando o Swift não diz `init?`; `throws` vira exceção; o caso `low` de `@objc enum Kind` é `KindLow`.
- Um arquivo que usa outro precisa que o programa importe os dois.
- Não aparece o que o Objective-C não vê (`struct`, genérico, função fora de classe) nem o que está em "Fora, por ora", como `async`.
- O resultado fica guardado pelo conteúdo dos arquivos. Alvo mínimo no macOS: 14, o do host.

## Fora, por ora

Um membro que usa um destes tipos não aparece na classe: `Class`, estrutura com vetor ou união dentro, e bloco com um desses, com `NSError **` ou que
responde uma estrutura. Um parâmetro assim que aceita nulo só aceita `null`; um protocolo que exige um método assim não tem `implement`. Em x86_64, uma função de C que recebe ou devolve estrutura não aparece (método, sim).
Quando a chamada dá certo e também preenche o `NSError`, como um aviso do compilador do Metal, o aviso se perde, igual ao Swift.

## Medidas (2026-12-23, macOS arm64)

- **Chamada:** em instruções executadas, já com a reserva de objetos temporários, contra o mesmo pedido escrito à mão com `objc_msgSend`: `count` 1.452 (era 1.628),
  objeto criado e devolvido 3.320 (4.096), objeto que volta 3.428 (3.659), texto como argumento 4.127 (6.128); escrever na área de transferência 434 mil
  (450 mil), ler 115 mil (117 mil).
- **Sobra:** nenhuma em 100 mil chamadas de cada tipo (`apple_lifetime`).
- **Quadro do Metal:** o renderer da UI por `apple:` leva o mesmo tempo que levava por `objc_msgSend` à mão (0,2 a 0,4 ms por quadro no exemplo de
  referência, com a mesma imagem) e 1 a 2% mais instruções; num quadro sintético de 40 desenhos, 248 µs contra 242 e 575 mil instruções contra 505 mil
  (`native-webgpu/tools/frame-cost.ts`).
- **Tipos:** ler o SDK pela primeira vez leva de 3 a 25 s por framework com a máquina ocupada; depois, até 41 ms. Gerar o que o programa usa: 33 ms. No
  editor, `NSPasteboard` com todos os membros e as classes que eles citam são 548 KB e 0,5 s a mais de `tsc`; AppKit e Foundation inteiros, 1,4 MB, 0,9 s e
  167 MB de memória.
- **Corpos:** AppKit, Foundation, Metal e Security inteiros (8,6 MB de TypeScript gerado) passam no TS Native Strong sem nenhum erro.

## Provas

`fixtures/checks/apple/` (`apple_call`, `apple_memory`, `apple_lifetime`, `apple_swift`, `apple_listener`, `apple_subclass`) e `generate.test.ts`.
