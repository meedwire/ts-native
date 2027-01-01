# android:

`import { Intent } from "android:android.content"`: as classes de um pacote do Android ou do Java dele, com os tipos do SDK. Só para Android, num app ou
numa biblioteca (`--artifact=shared`); noutro alvo é erro de compilação.

## Como funciona

1. `sdk.ts` abre o `android.jar` da plataforma mais nova instalada (`ANDROID_HOME` ou a pasta padrão) e `class-file.ts` lê cada `.class` pedida: nomes,
   descritores, genéricos, constantes e as anotações de nulo.
2. `generate.ts` escreve TypeScript só com o que o programa nomeia: a classe entra se foi citada, e o membro se o nome dele aparece no programa. Classe e
   método são procurados uma vez.
3. `pipeline/system-modules.ts` põe o resultado no programa como fonte virtual. Dali em diante é TypeScript comum, conferido e compilado como o resto.

`types.ts` diz como cada tipo atravessa; `runtime/android.ts` faz as chamadas; `runtime/host.ts` guarda a Activity.

## Regras

| Assunto | Regra |
| --- | --- |
| Nome | o do Java. Classe de dentro: `ClipData_Item` |
| Construtor | `new Intent("a.b.VIEW", uri)` |
| Sobrecarga | o mesmo nome, escolhida pelo que se dá. Se o TypeScript não distingue, o tipo vai no nome: `putExtraInt`, `putExtraLong`, `Math.absDouble` |
| Campo e constante | `rect.left`, `Intent.ACTION_VIEW` |
| Texto, bytes, booleano, número, lista | `string`, `Uint8Array`, `boolean`, `number`, `T[]`: são copiados. Um `Uint8Array` que o Java preenche volta preenchido |
| `char` | é um número: `append(65)` |
| Parâmetro `Object` | aceita um objeto ou um texto |
| Classe de um objeto | `Uri.cast(x)` devolve `Uri` ou `null`, perguntando ao Java |
| Classe como argumento | `context.getSystemService(ClipboardManager)` devolve `ClipboardManager` |
| Pode ser nulo | `T \| null`, também quando o SDK não diz |
| Exceção do Java | vira `Error` com o método e o texto dela |
| `long` | `number`. O que passa de 2^53 lança `RangeError`; `int`, `short` e `byte` fora do limite também |
| Tempo de vida | `features/native-object`: o bloco que criou devolve |
| A Activity do app | `import { activity } from "android:app"`; quem monta o app a entrega com `provideActivity`, de `android:host` |
| A resposta de outra Activity | `startForResult(intent, (resultado, dados) => ...)`, de `android:app`: ver abaixo |
| O mesmo objeto | `a.equals(b)`: `===` compara as caixas, não o objeto do Java |

## Quando o Java chama o programa

```ts
new Thread(() => { ... });
list.sort((a, b) => a.hashCode() - b.hashCode());
view.setOnDateChangeListener((_view, year, month, day) => { ... });
const names = Iterator.implement({ hasNext: () => at < all.length, next: () => all[at++] });
```

- Interface que pede um método só: a função vai no lugar dela. As outras, ou para guardar o objeto: `X.implement({ ... })`. O método que o Java já traz
  pronto (`default`) é opcional.
- `runtime/Listener.kt` é o objeto que o Java vê (um `Proxy`), e só entra no app que usa isto. A função vive enquanto o Java alcançar o objeto.
- **Thread:** a função roda sempre na thread do programa. Um método sem resposta chamado noutra thread vai para a fila dela; um que precisa de resposta lança
  uma exceção no Java, porque ele não pode esperar.
- `ptr` não passa por função guardada em valor: perde o byte alto, onde o Android marca o `JNIEnv` da thread principal. Por isso cada função pede o dela.
- Erro que a função não trata volta para o Java como exceção, com o texto dela.

## A resposta de outra Activity

O Android entrega `onActivityResult` a um método da classe da Activity, que é de quem monta o app. O contrato com ele é uma função:

```kotlin
private external fun nativeActivityResult(request: Int, result: Int, data: Intent?)
override fun onActivityResult(request: Int, result: Int, data: Intent?) {
    try { nativeActivityResult(request, result, data) } catch (_: UnsatisfiedLinkError) { return }
}
```

`runtime/answers.ts` a entrega ao Java com `RegisterNatives` no primeiro `startForResult`, e guarda a função de cada pedido. Só entra no programa que cita o nome. Vale
para a Activity que o Android refaz com a outra aberta; se ele encerrar o processo, a resposta não tem a quem chegar e é ignorada. Sem a função no host, o pedido lança e
diz qual falta.

## Um `.kt` do projeto

`import { Battery } from "./Battery.kt"` traz as classes públicas do arquivo, com as mesmas regras acima. `kotlin.ts` compila todos os `.kt` importados e lê as
`.class`. A CLI deixa essas classes em `<saída>.classes.jar`, sempre, vazio quando não há nenhuma; o Gradle do host o põe no app, e o próprio arquivo leva a
regra que impede o R8 de tirá-las.

- O compilador de Kotlin é o do Gradle do app, que passa os jars em `NATIVE_KOTLIN_COMPILER`. Fora dele, o mais novo que o Gradle já baixou nesta máquina.
- Propriedade é `getName()` e `setName(...)`; o que o `companion object` marca com `@JvmStatic` é estático; função fora de classe está em `BatteryKt`.
- `String` nunca é nulo e `String?` é `string | null`, como o Kotlin diz.
- Um arquivo que usa outro precisa que o programa importe os dois.
- A classe é achada pela thread que chama: numa thread criada pelo TypeScript, e enquanto os módulos do programa rodam (a biblioteca ainda está sendo carregada), o Java só conhece as do
  sistema. As de `android:extends`, abaixo, não têm esse limite.

## Uma classe que o Android faz sozinho

Um `JobService` ou um `Service` é criado pelo Android, pelo nome que está no manifesto, e tem de ser uma classe do app.

```ts
import { JobServiceCalls, JobServiceOfProgram } from "android:extends/android.app.job.JobService";
import { ServiceCalls, ServiceOfProgram } from "android:extends/android.app.Service+onStartCommand+onTimeout/2+onDestroy";

JobServiceOfProgram.answer(JobServiceCalls.implement({ onStartJob: (service, job) => true, onStopJob: (service, job) => false }));
```

- `extends.ts` escreve em Kotlin a classe `dev.nativets.extended.<Nome>OfProgram`, com os métodos abstratos e os que vêm depois de `+` (`/n` escolhe a sobrecarga de n parâmetros), e ela
  entra pelo mesmo caminho de um `.kt` importado. Cada método dá o objeto e o que recebeu à resposta do programa; sem ela, vale o do Java.
- A resposta é dada no topo de um módulo. Se o Android chama a classe antes, ela espera os módulos terminarem.
- O manifesto é de quem monta o app: diga o serviço com `whenExtended`, de `native:link`.
- As classes daqui e o `Listener.kt` são pedidas ao carregador do app (`androidClassOfTheApp`), porque o `FindClass` não as acha enquanto a biblioteca é carregada.

`import { context } from "android:context"` é o `Context` do processo, com ou sem Activity. Use `activity`, de `android:app`, só para o que é da tela.

## Fora, por ora

`char[]`, `boolean[]`, `short[]` e lista de listas (o parâmetro só aceita `null`). Uma classe abstrata (`BroadcastReceiver`, `WebViewClient`) se faz com `android:extends`, acima; passar a função direto só vale para interface.

## Medidas (2026-12-23, emulador arm64, SDK 36)

- **Chamada**, contra o mesmo pedido escrito à mão com JNI, em nanossegundos: sem argumento 10.117 → 426; com um `int` 14.054 → 544; objeto criado e
  devolvido 11.267 → 3.145; objeto que volta 13.357 → 1.839; texto que entra 63.438 → 3.984; texto que sai 68.286 → 1.671; abrir um link 99.760 → 12.846.
- **Sobra** em 100 mil chamadas de cada tipo (`android_lifetime`): no máximo 1 objeto e 7 KiB.
- **Tipos:** abrir o SDK, 170 ms. No editor, tudo o que a área de transferência ou os segredos citam é 1 MB de tipos: 0,8 a 1,3 s a mais de `tsc` e cerca de
  80 MB.
- **Corpos:** 5.800 classes de 30 pacotes passam no TS Native Strong sem nenhum erro.

## Provas

`generate.test.ts` e, num aparelho ou emulador, `fixtures/checks/android/android_call.ts`, `android_lifetime.ts`, `android_kotlin.ts` e `android_listener.ts`:
`bun scripts/android/run-on-art.ts fixtures/checks/android/android_call.ts --serial=<aparelho>`.
