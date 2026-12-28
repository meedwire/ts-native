# Interoperabilidade ts-native: JSI, Swift e JVM

Auditoria de código e smoke local em 2026-09-25. Este documento distingue
implementação existente, evidência executada e trabalho ainda necessário.

## Objetivo e escopo

Objetivo verificável: descrever as fronteiras atuais e demonstrar Java/Kotlin
chamando ts-native e ts-native chamando a JVM sem um adaptador C++.
Não-objetivos: reimplementar Fabric/JSI, mudar ABI pública, migrar todo o
React Native ou eliminar os runtimes internos do sistema operacional/JVM.

Arquivos desta entrega: `fixtures/labs/native-jvm-interop/*`,
`scripts/android/check-native-jvm-interop.ts`, este documento e referências em
`ARCHITECTURE.md`/`KNOWN_ISSUES.md`. Não altera o compilador nem hosts de UI.
Validação: smoke JVM, variante Kotlin, inspeção de símbolos/dependências,
`bun run check:ai`, `bun run check:compiler:quick`, `bun run check:compiler`.

## Conclusão arquitetural

JNI e JSI são interfaces diferentes. O compilador já consegue emitir a ABI JNI
diretamente; não precisamos gerar C++ para conversar com Java/Kotlin JVM.
Swift já consome uma biblioteca ts-native por funções com convenção C.
Continuar usando JSI/Fabric do React Native mantém uma dependência de C++.

| Caminho | Fronteira real | C++ do adaptador |
| --- | --- | --- |
| Swift/Kotlin → ts-native | módulo escrito do que a entrada exporta (`--module`), cópia de cada valor | Não |
| Java/Kotlin → ts-native | JNI `Java_*` emitido como assembly | Não |
| ts-native → Java/Kotlin JVM | slots de `JNIEnv*` via `foreign.table` | Não |
| JS React Native → módulo ts-native | Cxx TurboModule JSI → export ABI C | Sim, gerado pelo module kit |
| ts-native → Fabric no exemplo no-JS | FFI → shim C → classes C++ de Fabric | Sim |

“ABI C” descreve convenção de chamada, representação e símbolos; não exige
implementar a função em C. Da mesma forma, remover C++ do nosso adaptador não
significa remover C++ da implementação da JVM, do React Native ou do SO.

## JSI e React Native existentes

`packages/ts-native-module-kit/src/react-native-android.ts` gera header, implementação
e CMake de um Cxx TurboModule. Cada método recebe `jsi::Runtime`/`jsi::Value`,
valida argumentos, cria `AsyncPromise`, obtém `JNIEnv` e contexto Android,
chama `method.nativeSymbol` e resolve/rejeita a promise pelo status nativo.
O retorno público é uma promise; isso não demonstra execução do trabalho
nativo em outra thread: a chamada ao símbolo está no corpo do método gerado.
O target vincula `ReactAndroid::jsi` e `fbjni::fbjni`.

Esse caminho elimina a necessidade de escrever o TurboModule manualmente,
mas não elimina seu C++. `packages/ts-native-module-kit/src/android.ts` separa
`linkAndroidLibrary` (assembly + fontes/bibliotecas do manifesto de link)
de `buildReactNativeAndroidModule` (inclui a geração do adaptador C++).
Uma biblioteca JNI direta usa o primeiro modelo, sem contratar o segundo.

A prova `rn-fabric-nojs` foi outro caminho. Saiu do repositório em 2026-12-25 (está no histórico: `git show ed41bffd:examples/rn-fabric-nojs/README.md`). Seu
`android/app/src/main/jni/ntsc/ntsc_fabric_shim.cpp` inclui APIs C++ de Fabric,
obtém `UIManager`, constrói props/nodes e expõe funções `extern "C"` ao TS.
O README do exemplo registra que Hermes ainda inicializa. Não executar render
em JS não remove o runtime nem resolve a identidade de eventos: o experimento
documenta limitações de `instanceHandle` e um callback de toque genérico.

A [documentação do React Native sobre JSI](https://reactnative.dev/architecture/landing-page)
confirma a interface entre JavaScript e objetos C++. Trocar a implementação de
um módulo por Kotlin não remove automaticamente essa camada do React Native.
Não há, nesta auditoria, um substituto binário de JSI que elimine esse requisito.

## Ser chamado: `--module=<Nome>`

```ts
/** The sum of the prices. */
export function total(prices: number[]): number { return prices.reduce((sum, price) => sum + price, 0); }
```

`ntsc compile cart.ts -o cart.dylib --artifact=shared --module=Cart` escreve, ao lado da biblioteca, o módulo que o Swift importa (`import Cart`, depois
`Cart.total([10, 20])`); no Android, `--module=com.example.Cart` põe o objeto de Kotlin em `<saída>.classes.jar`. Mudar a assinatura no TypeScript para a
compilação de quem chama. Tipos, threads, erros e medidas: `packages/ts-native-compiler/src/features/exports/README.md`.

O host da UI no macOS (`packages/ts-native-ui-macos/host/main.swift`) é um exemplo: importa `NativeApp`, o módulo do próprio app, e chama as funções
`ntui_host_*` por ele (a lista está em `ABI_SYMBOLS.md`, "Exports do app de interface"). Não há `dlopen` nem `dlsym`: uma função que muda para a compilação
do host.

## Chamar o sistema: `apple:`, `android:` e `c:`

```ts
import { NSPasteboard } from "apple:AppKit";                       // clipboard.macos.ts
NSPasteboard.generalPasteboard.setStringForType(text, NSPasteboardTypeString);

import { activity } from "android:app";                            // clipboard.android.ts
import { ClipboardManager, ClipData } from "android:android.content";
activity.getSystemService(ClipboardManager)?.setPrimaryClip(ClipData.newPlainText("", text));
```

Classes, métodos e tipos vêm do SDK instalado; não há texto de assinatura, ponteiro nem `retain`/`release` para escrever. Um tipo errado, um nome errado ou um
`null` esquecido param a compilação. As regras de cada lado, os limites e as medidas estão em `packages/ts-native-compiler/src/features/apple/README.md` e
`packages/ts-native-compiler/src/features/android/README.md`; quem devolve cada objeto, em `features/native-object/README.md`. Para o editor conhecer esses
módulos: `ts-native types`.

No Android, chame o sistema de funções, componentes e handlers. O topo de um módulo roda antes da Activity e, num app, fora da thread principal.

Uma função de C vem do cabeçalho dela, e a biblioteca entra no link sozinha:

```ts
import { access, F_OK } from "c:unistd.h";                         // macOS, iOS e Android
const there = access("/etc/hosts", F_OK) === 0;
```

O C não diz quem é dono de um ponteiro: `ptr` é endereço cru. Regras e limites em `packages/ts-native-compiler/src/features/c/README.md`.

No macOS e no iOS, muitas chamadas seguidas, como as de um quadro, vão dentro de `autoreleasepool(() => { ... })`, de `apple:Foundation`.

O caminho é o TypeScript: `examples/battery` lê a bateria nos dois sistemas sem uma linha de Swift nem de Kotlin. Um framework da Apple sem um cabeçalho com tudo
(`IOKit`) é importado por cabeçalho, com o caminho do `#import`: `apple:IOKit/ps/IOPowerSources`.

**Opcional**, para código que já existe: um arquivo de Swift ou de Kotlin entra no projeto e é importado, com os tipos que ele declara:

```ts
import { Battery } from "./battery.swift";                         // battery.macos.ts
import { Battery } from "./Battery.kt";                            // battery.android.ts
```

A CLI compila o arquivo com o app; mudar um tipo no Swift ou no Kotlin para a compilação do TypeScript que o usa. Exemplos: `fixtures/checks/apple/swift` e `fixtures/checks/android/kotlin`.

## O que um app pede ao sistema: `native-app`, `native-clipboard`, `native-secrets`, `native-file-picker`

Quatro pacotes independentes, cada um com uma API só para macOS, Windows, Android e iOS. Quem não importa um não leva nada dele. Exemplo: `examples/system`.

| pacote | função | macOS | Windows | Android | iOS |
| --- | --- | --- | --- | --- | --- |
| `native-secrets` | `readSecret(serviço, conta)`, `writeSecret`, `removeSecret` | Chaveiro | registro do usuário (`HKCU\Software\<serviço>`), cifrado por DPAPI | preferências do app, cifradas (AES-GCM) por uma chave do `AndroidKeyStore` | Chaveiro |
| `native-clipboard` | `writeClipboard(texto, { secret })`, `readClipboard()` | `NSPasteboard` | `user32` | `ClipboardManager` | `UIPasteboard` |
| `native-file-picker` | `pickFile({ accept, maxBytes })`, `pickFiles` | `NSOpenPanel` | `GetOpenFileNameW` | `ACTION_OPEN_DOCUMENT` | `UIDocumentPickerViewController` |
| `native-app` | `openLink(endereço)` | `NSWorkspace` | `ShellExecuteW` | `Intent.ACTION_VIEW` | `openURL:` |
| `native-app` | `quitApp()` | `terminate:` | `WM_CLOSE` na janela | `finishAndRemoveTask` | lança: o sistema não deixa |
| `native-app/storage` | `dataFolder`, `openStore` | `Application Support` | `%APPDATA%` | `filesDir` | `Library/Application Support` do app |
| `native-app/activity` | `isActive`, `onActiveChange` | `NSApplication` | `SetWinEventHook` | `ActivityLifecycleCallbacks` | `UIApplication` |
| `native-app/links` | `onLink` | Apple event `GURL` | `HKCU\Software\Classes` | `Intent` da Activity | `URLContexts` da cena |

- Um segredo que não existe é `undefined` (ou `false` ao remover); qualquer outra recusa do sistema lança, para o app não confundir "vazio" com "trancado".
- `secret` marca a cópia como confidencial: os históricos da área de transferência não a guardam, o Android não mostra o texto, e o iOS não a leva aos outros aparelhos da pessoa.
- `pickFile` responde `null` a quem desistiu, e o que dá errado é um `FilePickerError` com `code`: ver `packages/native-file-picker/README.md`.
- `openLink` só abre `http`, `https`, `mailto`, `tel` e `sms`: outro endereço poderia executar um programa.
- No Android o sistema chega com a janela: chame de componentes e de eventos, não do topo de um módulo. Antes disso a chamada lança e diz por quê.
- O Chaveiro reconhece o app pela assinatura: ver `macos.sign` em `TS_NATIVE_CLI.md`.
- No iOS, ler o que **outro app** copiou faz o sistema perguntar à pessoa, e a chamada espera a resposta. `openLink` não sabe na hora se há quem abra: o erro vai para o console.
- Em outro sistema (Linux) as funções lançam.

Por dentro, cada sistema é um arquivo (`clipboard.macos.ts`, `clipboard.windows.ts`, `clipboard.android.ts`) e o compilador pega o do alvo; o que é de um sistema
só, como ler as preferências de outro app no Mac, fica no app que precisa. No macOS, no iOS e no Android os quatro chamam o sistema por `apple:` e `android:`. Testes: `native_app_links`, `native_app_storage`, `native_clipboard_board`, `native_secrets` e `native_file_picker_panel` na matriz.

## JNI direto: entrada, saída e lifecycle

Entrada:

```text
Java native / Kotlin external
  → JVM resolve Java_interop_NativeMath_add
  → wrapper JNI emitido pelo compilador
  → normalização dos argumentos → corpo TS → normalização do retorno
```

`native:jni` detecta a surface de decorators. `features/jni/metadata.ts` coleta
metadata e `parser/lower.ts` sintetiza funções com `rawAbi: "jni"`.
`llvm/emitter/statements-functions.ts` faz marshaling de entrada/saída.
No modo `implicit`, `JNIEnv*` e o objeto/classe são parâmetros escondidos do
corpo TS; no modo `explicit`, são os dois primeiros parâmetros declarados.
O decorator não cria uma classe JVM nem instancia automaticamente uma classe TS.
O host deve declarar métodos com nomes e descritores compatíveis.

| Host JVM | Surface usada no exemplo TS | Evidência |
| --- | --- | --- |
| Java `int` / Kotlin `Int` | `number` no método JNI; `i32` no retorno FFI | Negativos e `INT_MIN` |
| Java/Kotlin `String` | `string` no método JNI | ASCII com cópia/conversão |
| Java `boolean` / Kotlin `Boolean` | `boolean` | Probe com falha; não aprovado |
| Objeto/classe/método JNI | `Env`/`ObjectRef` na entrada, `ptr` no FFI deste exemplo | Handles opacos; sem acesso ao layout JVM |

O significado de `number` na assinatura JNI deste exemplo é `jint`; isso não
autoriza declarar o método como `double` no host. Descritor `(I)I` significa
um parâmetro inteiro e retorno inteiro. A ABI física deve coincidir mesmo
quando o TypeScript aceita aliases que parecem equivalentes.

Saída:

```text
corpo TS → foreign.table("jni", { receiver: 0 })
  → JNIEnv* do argumento atual → tabela → função no slot canônico
  → método Java/Kotlin → retorno JNI → valor TS
```

O zero indica a posição do argumento receptor, não um `JNIEnv*` nulo. O catálogo
em `features/ffi/jni-table.generated.ts` define slots, como `GetStaticMethodID`
e `CallStaticIntMethodA`. Não há chamada de método C++ nem necessidade de
compilar um arquivo que inclua `jni.h`. O uso de variantes `A` evita varargs:
o exemplo escreve um `jint` em um buffer `jvalue` de oito bytes.

O exemplo chama `initialize` uma vez antes dos outros métodos, no mesmo thread.
Esse método invoca o `main` da biblioteca para inicializar módulos/runtime.
Não implementa inicialização concorrente, unload/reload ou `JNI_OnLoad` genérico.
Não guardar `JNIEnv*` em global nem reutilizá-lo em outro thread. Para threads
nativas seria necessário um contrato de `JavaVM`/attach/detach e class loader.

Referências locais não podem escapar da chamada sem promoção a global;
`NewGlobalRef` exige `DeleteGlobalRef`. O exemplo libera seu buffer e a referência
local da classe, consulta `ExceptionCheck` após chamar Java e preserva a exceção
pendente. Não traduz exceções da JVM em exceções TS. Os contratos de thread,
referências e argumentos estão na [especificação JNI](https://docs.oracle.com/en/java/javase/21/docs/specs/jni/design.html).

O GC ts-native e o GC JVM continuam independentes. Um handle JNI não é um
ponteiro para campos de objeto Java, nem uma raiz automática para o GC TS.

### Integração com Android TS Native UI

O [cinterop de Kotlin/Native](https://kotlinlang.org/docs/native-c-interop.html)
consome bibliotecas C, mas trocar Kotlin JVM por Kotlin/Native não é uma simples
troca do binding Android. Kotlin JVM já oferece
[métodos `external` via JNI](https://kotlinlang.org/docs/java-interop.html#using-jni-with-kotlin).

Direção proposta: manter o compilador neutro e reutilizar JNI direto para novos
consumidores Kotlin/Java; manter ABI C explícita para Swift. Portar módulos de
negócio para essas fronteiras não requer JSI. Para remover C++ de uma aplicação
que usa Fabric, o host/renderer também precisa sair de Fabric ou ser substituído;
apenas alterar o module kit seria insuficiente. O host Android do TS Native UI já
segue outra rota: uma Activity Kotlin e o `.so` do app, sem C++ (`packages/ts-native-ui-android/host`).

Antes de uma migração de produção: resolver o canário boolean; fixar contrato
Unicode; gerar/verificar descritores Kotlin/Java; preservar classes/métodos no
R8; validar initialization/ownership e threads; executar smoke no ART real e
inspecionar dependências do APK. Esses itens são trabalho pendente, não suporte
declarado por este documento.

## Criação de módulos React Native

A aplicação dessa arquitetura ao fluxo `ts-native create-rn-module` está documentada
em [RN_MODULES.md](RN_MODULES.md): autoria TypeScript, JNI direto, registro Apple
e provider WinRT, com a complexidade de integração concentrada no tooling.
