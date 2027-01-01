# Falar com o sistema e usar componentes nativos, só com TypeScript

As classes da Apple e do Android são importadas no TypeScript, com os tipos do SDK instalado. Você escreve só TypeScript: não há arquivo de ponte, gerador para
rodar, JSON no meio nem registro de módulo. Um nome errado, um tipo errado ou um `null` esquecido param a compilação.

| O que você quer | Como |
| --- | --- |
| Usar uma classe do macOS ou do Android | [`apple:` e `android:`](#usar-uma-classe-do-sistema), só TypeScript |
| Saber quando algo acontece no sistema | [uma função TypeScript](#quando-o-sistema-chama-você) no lugar do bloco ou do listener |
| Pôr um mapa, uma página da web ou um calendário na tela | [`nativeView`](#componentes-nativos-na-tela), só TypeScript |
| Aproveitar um código que já existe em Swift ou Kotlin (opcional) | [importar o arquivo](#opcional-um-arquivo-em-swift-ou-kotlin) `.swift` ou `.kt` |
| Chamar o TypeScript de um app em Swift ou Kotlin | [`--module`](#o-caminho-contrário-swift-e-kotlin-chamando-o-typescript) |

Copiar texto, guardar um segredo, abrir um link e escolher um arquivo já estão prontos em `native-clipboard`, `native-secrets`, `native-app` e `native-file-picker`.

## Guardar dados

Num app, `localStorage` e `sessionStorage` funcionam como no navegador, sem import. O projeto do `init` já vem pronto; num app mais antigo, ponha `native-app` nas dependências e
`"types": ["app", "@meedwire/native-app/globals"]` no `tsconfig.json`.

```ts
localStorage.setItem("tema", "escuro");       // já gravado quando a chamada volta
localStorage.getItem("tema");                 // string | null
for (let i = 0; i < localStorage.length; i++) console.log(localStorage.key(i));
```

`localStorage.tema` não compila: use `getItem` e `setItem`. Não há limite de 5 MB nem o evento `storage`, e a chave vazia é recusada. No macOS e no Windows, um serviço em segundo plano roda em outro
processo e não abre o `localStorage` da janela: ali, use `createKv({ id })` com um id só dele, e fale com a janela por `BroadcastChannel`.

Para mais que textos, `native-app/storage` guarda na pasta privada do app, no macOS, iOS, Android, Windows e Linux. Mudar uma chave grava só ela. No Linux a pasta é
`$XDG_DATA_HOME/<id>` (ou `~/.local/share/<id>`), e o id é passado na chamada: `openStore("preferencias", "com.empresa.app")`.

```ts
import { createKv, openStore } from "@meedwire/native-app/storage";

const prefs = openStore("preferencias");   // só textos
prefs.write("tema", "escuro");
prefs.read("tema");                         // string | undefined

const box = createKv({ id: "loja" });       // texto, número, booleano, bytes e objeto conferido
box.set("volume", 3);
box.getNumber("volume");                    // number | undefined
box.setObject("pedido/42", { id: 42, itens: ["pão"] });
box.getObject<{ id: number; itens: string[] }>("pedido/42");
box.addOnValueChangedListener((chave) => console.log("mudou", chave));
```

`createKv` tem a API do `react-native-mmkv`, sem os hooks, sem cifra e com arquivo próprio; `existsKv(id)`, `deleteKv(id)` e `deleteStore(nome)` completam. Quem tira algo pessoal chama `trim()` em seguida: sem ele os bytes ficam no arquivo até ele ser refeito. O que muda
está no `README.md` de `native-kv`.

A gravação é feita na própria chamada. `flush` pede ao sistema que a ponha no disco, contra uma queda de energia (no macOS e no iOS o SSD ainda pode segurá-la no
cache, então ali não é garantia), e é chamado sozinho ao sair e ao perder o primeiro plano.
Para uma coleção grande, use uma chave por documento (`pedido/<id>`): um valor é sempre gravado inteiro. Um programa que não é app abre um arquivo com
`openKvAt(caminho)`, de `native-kv` (também no Linux); o contrato está no `README.md` do pacote. Segredos vão em `native-secrets`.

## Imagem da janela

Para um relato de problema, `captureWindow` dá a página como está na tela. É a página do app, não a tela do aparelho: não pede permissão e funciona com a janela coberta.

```tsx
import { captureWindow } from "@meedwire/ts-native-ui/capture";

const taking = captureWindow();                     // a imagem é desta hora
isPanelOpen.set(true);                              // o painel não sai nela
const { url, width, height } = await taking;        // "data:image/jpeg;base64,…"
```

`url` vai direto num `<img src>`. `{ maxWidth: 1600, quality: 0.7 }` são os valores de quem não diz nada; `quality` vai de 0 a 1, como em `canvas.toDataURL`. O JPEG é feito em outra thread. Não
sai na imagem o que o sistema desenha por cima: um componente nativo, o teclado e a barra de título. Sem janela, a promessa é recusada.

## Um arquivo por sistema

O nome antes do sufixo é o mesmo. Quem usa importa sem o sufixo, e o compilador pega o do alvo:

```
aparelho.ts            os outros sistemas (e o que o editor lê)
aparelho.macos.ts
aparelho.android.ts
aparelho.windows.ts
```

```ts
import { compartilhar, sistema } from "./aparelho";
```

Os arquivos têm que exportar os mesmos nomes. O código de um sistema não entra no binário do outro.

## Usar uma classe do sistema

**macOS**, `aparelho.macos.ts`:

```ts
import { NSModalResponseOK, NSOpenPanel, NSSound } from "apple:AppKit";
import { NSProcessInfo } from "apple:Foundation";

export function sistema(): string { return NSProcessInfo.processInfo.operatingSystemVersionString; }

export function avisar(): void { NSSound.soundNamed("Ping")?.play(); }

/** O caminho da imagem escolhida, ou null se a pessoa desistiu. */
export function escolherImagem(): string | null {
  const painel = NSOpenPanel.openPanel();
  painel.canChooseDirectories = false;
  painel.allowsMultipleSelection = false;
  if (painel.runModal() !== NSModalResponseOK) return null;
  return painel.URLs[0]?.path ?? null;
}
```

**Android**, `aparelho.android.ts`:

```ts
import { activity } from "android:app";
import { Intent } from "android:android.content";
import { BatteryManager, Build, Build_VERSION, VibrationEffect, Vibrator } from "android:android.os";

export function sistema(): string { return `${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build_VERSION.RELEASE}`; }

/** A bateria, de 0 a 100. */
export function carga(): number | null {
  return activity.getSystemService(BatteryManager)?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?? null;
}

export function avisar(): void {
  activity.getSystemService(Vibrator)?.vibrate(VibrationEffect.createOneShot(40, VibrationEffect.DEFAULT_AMPLITUDE));
}

export function compartilhar(texto: string): void {
  const pedido = new Intent(Intent.ACTION_SEND);
  pedido.setType("text/plain");
  pedido.putExtra(Intent.EXTRA_TEXT, texto);
  activity.startActivity(Intent.createChooser(pedido, "Compartilhar"));
}
```

Um exemplo inteiro, com a bateria lida no macOS, no Android e no iOS: `examples/battery`.

Para abrir outra tela do Android e receber a resposta, `startForResult` no lugar de `activity.startActivityForResult`:

```ts
import { startForResult } from "android:app";
import { Activity } from "android:android.app";

startForResult(pedido, (resultado, dados) => {
  if (resultado === Activity.RESULT_OK) usar(dados?.getData() ?? null);
});
```

`activity` é a Activity do app. No Android, chame o sistema de componentes e de eventos: o topo de um módulo roda antes de ela existir.

### Do exemplo em Swift ou Kotlin para o TypeScript

A documentação da Apple e do Android serve como está. O que muda é a forma de escrever:

| Swift ou Objective-C | TypeScript |
| --- | --- |
| `NSPasteboard.general`, `[NSPasteboard generalPasteboard]` | `NSPasteboard.generalPasteboard` |
| `[board setString:t forType:k]` | `board.setStringForType(t, k)`: as partes do nome se juntam |
| `[[NSURL alloc] initWithString:t]` | `NSURL.initWithString(t)` |
| `NSButton()` | `NSButton.new()` |
| `x as? NSURL` | `NSURL.cast(x)`: `NSURL` ou `null` |
| `CGRect(x: 0, y: 0, width: 10, height: 10)` | `{ origin: { x: 0, y: 0 }, size: { width: 10, height: 10 } }` |
| `try` com `NSError` | exceção, com a mensagem do sistema |

| Kotlin ou Java | TypeScript |
| --- | --- |
| `Intent(ACTION_VIEW, uri)` | `new Intent(Intent.ACTION_VIEW, uri)` |
| `view.isEnabled = true` | `view.setEnabled(true)`: os nomes são os do Java |
| `Build.VERSION.RELEASE` | `Build_VERSION.RELEASE`: classe de dentro leva `_` |
| `getSystemService(Vibrator::class.java)` | `getSystemService(Vibrator)` |
| `x as? Uri` | `Uri.cast(x)`: `Uri` ou `null` |
| `a == b` | `a.equals(b)` |
| `putExtra("n", 1L)` | `putExtraLong("n", 1)`, quando o TypeScript não distingue as versões |

- **Nomes da Apple são os do Objective-C**, não os que o Swift encurta. Na página da Apple, escolha "Objective-C" no alto.
- **Textos, números, listas e bytes são copiados.** Objetos do sistema continuam lá; o programa os devolve quando deixa de usar.
- **O que pode ser nulo é `T | null`**, mesmo quando o SDK não avisa.
- **O módulo é o framework:** `apple:AppKit`. Um que não tem cabeçalho com tudo, como o IOKit, entra por cabeçalho, com o caminho do `#import`:
  `apple:IOKit/ps/IOPowerSources`. Os `#define` de texto e de número são constantes, como em `kIOPSCurrentCapacityKey`.
- **Só entra o que você nomeia.** Importar `AppKit` para usar uma classe não traz o resto.

Para o editor completar esses nomes, rode uma vez a cada classe nova que importar:

```bash
bunx ts-native types
```

### Permissões do Android

Declare no `ts-native.json`. A de internet entra sozinha quando o programa usa `fetch`:

```json
"android": { "permissions": ["android.permission.CAMERA", "android.permission.VIBRATE"] }
```

Câmera, localização e outras também precisam de um pedido à pessoa:

```ts
import { activity } from "android:app";
import { PackageManager } from "android:android.content.pm";

const CAMERA = "android.permission.CAMERA";
export function temCamera(): boolean { return activity.checkSelfPermission(CAMERA) === PackageManager.PERMISSION_GRANTED; }
export function pedirCamera(): void { activity.requestPermissions([CAMERA], 1); }
```

A resposta ainda não chega como evento: chame `temCamera()` de novo quando a pessoa tentar usar a câmera.

## Quando o sistema chama você

Onde a Apple pede um bloco, ou o Android uma interface de um método, vai uma função:

```ts
import { NSApplicationDidBecomeActiveNotification } from "apple:AppKit";
import { NSNotificationCenter, NSOperationQueue } from "apple:Foundation";

/** Chama `faz` sempre que a pessoa volta ao app. */
export function aoVoltar(faz: () => void): void {
  NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(NSApplicationDidBecomeActiveNotification, null, NSOperationQueue.mainQueue, () => faz());
}
```

Um `delegate` ou uma interface de vários métodos se faz com `implement`:

```ts
import { activity } from "android:app";
import { Sensor, SensorEventListener, SensorManager } from "android:android.hardware";

/** Diz a luz do ambiente, em lux, a cada mudança. Devolve como parar. */
export function aoMudarLuz(faz: (lux: number) => void): () => void {
  const sensores = activity.getSystemService(SensorManager), luz = sensores?.getDefaultSensor(Sensor.TYPE_LIGHT) ?? null;
  if (sensores === null || luz === null) return () => {};
  const ouvinte = SensorEventListener.implement({
    onSensorChanged: (evento) => { faz(evento?.values?.[0] ?? 0); },
    onAccuracyChanged: () => {},
  });
  sensores.registerListener(ouvinte, luz, SensorManager.SENSOR_DELAY_NORMAL);
  return () => sensores.unregisterListener(ouvinte);
}
```

- **A função roda na thread do programa**, mesmo que o sistema a chame de outra. Ela pode mudar um sinal, e a tela se refaz.
- **Uma chamada de outra thread que espera resposta não pode ser atendida.** No macOS o programa para dizendo qual foi; no Android o Java recebe uma exceção.
- **No macOS, a ação de um botão ou de um controle** é `controle.onAction(() => { ... })`.

## Componentes nativos na tela

`nativeView` transforma uma vista do sistema em um elemento da página. Ela recebe `className`, rola com a lista, é cortada pelos cantos arredondados e fica debaixo
dos menus da página.

`pagina.macos.ts`, uma página da web:

```ts
import { NSURL, NSURLRequest } from "apple:Foundation";
import { WKNavigationDelegate, WKWebView, WKWebViewConfiguration } from "apple:WebKit";
import { nativeView } from "@meedwire/ts-native-ui/native";

export const Pagina = nativeView({
  create: (_props: { endereco: string; aoAbrir: (titulo: string) => void }, agora) => {
    const pagina = WKWebView.initWithFrameConfiguration({ origin: { x: 0, y: 0 }, size: { width: 0, height: 0 } }, WKWebViewConfiguration.new());
    pagina.navigationDelegate = WKNavigationDelegate.implement({
      webViewDidFinishNavigation: (vista) => { agora().aoAbrir(vista.title ?? ""); },
    });
    return pagina;
  },
  update: (pagina, props) => {
    const url = NSURL.URLWithString(props.endereco);
    if (url !== null && pagina.URL?.absoluteString !== props.endereco) pagina.loadRequest(NSURLRequest.requestWithURL(url));
  },
  destroy: (pagina) => { pagina.stopLoading(); },
});
```

Na tela, é um componente como os seus, e as props dele são conferidas:

```tsx
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Pagina } from "./pagina";

const titulo = signal("Abrindo");

export default function App(): UINode {
  return (
    <div className="tela">
      <div>{titulo}</div>
      <Pagina className="pagina" endereco="https://example.com/" aoAbrir={(nome) => titulo.set(nome)} />
    </div>
  );
}
```

```css
.tela { display: flex; flex-direction: column; height: 100vh; }
.pagina { flex: 1; border-radius: 16px; }
```

| | Quando roda | O que faz |
| --- | --- | --- |
| `create(props, agora)` | o elemento aparece na tela pela primeira vez | cria a vista e a devolve |
| `update(vista, props)` | uma vez depois do `create`, e a cada mudança de props | leva as props para a vista |
| `destroy(vista)` | o elemento saiu | para o que estiver rodando; a memória é devolvida sozinha |

- **Num evento, use `agora()`, não as props do `create`.** O evento chega depois, quando as props já podem ser outras.
- **O tamanho e o lugar vêm do CSS.** Não os defina na vista: estique-o com `flex`, ou dê altura à classe. Sem nenhum dos dois ele tem 150 px, como um `<iframe>`.
- **A vista é criada quando entra na tela.** Numa lista virtual, a linha que sai tem a vista destruída, e ela é refeita na volta: guarde o estado fora dela.
- **Só paga quem usa.** Um app sem `nativeView` não leva nada disso.

No Windows, `create` devolve o `HWND`, e `native-app/win32` tem `childWindow` e `onControl`. O exemplo `examples/native-view` tem o mesmo calendário nos quatro sistemas
e uma lista de mapas do macOS e do iOS:

```bash
bun run scripts/run-example.ts --example=native-view
bun run scripts/run-example.ts --example=native-view --entry=map.tsx
```

Limites: dentro de um grupo translúcido (`opacity`) a vista não é cortada, e a captura de tela sem janela (`--shot`) mostra o lugar dela vazio.

## Opcional: um arquivo em Swift ou Kotlin

O caminho normal é só TypeScript, como em tudo acima. Um arquivo destes é uma opção para dois casos: o código já existe, ou a API só existe em Swift. Quando o Android pede uma classe sua (`WebViewClient`, `BroadcastReceiver`), é
`android:extends/<classe>` que a escreve, e o programa continua só em TypeScript. O arquivo fica na pasta do projeto e é importado como um módulo. A CLI o compila com o app.

`OuvintePagina.kt`:

```kotlin
package guia

import android.webkit.WebView
import android.webkit.WebViewClient

fun interface AoAbrir { fun abriu(titulo: String) }

class OuvintePagina(private val aviso: AoAbrir) : WebViewClient() {
  override fun onPageFinished(vista: WebView, endereco: String) { aviso.abriu(vista.title ?: "") }
}
```

`pagina.android.ts`, a mesma `Pagina` do macOS:

```ts
import { activity } from "android:app";
import { WebView } from "android:android.webkit";
import { nativeView } from "@meedwire/ts-native-ui/native";
import { OuvintePagina } from "./OuvintePagina.kt";

export const Pagina = nativeView({
  create: (_props: { endereco: string; aoAbrir: (titulo: string) => void }, agora) => {
    const pagina = new WebView(activity);
    pagina.setWebViewClient(new OuvintePagina((titulo) => { agora().aoAbrir(titulo); }));
    return pagina;
  },
  update: (pagina, props) => { if (pagina.getUrl() !== props.endereco) pagina.loadUrl(props.endereco); },
  destroy: (pagina) => { pagina.destroy(); },
});
```

Este app usa a rede por uma classe do Android, o que o compilador não vê: declare `android.permission.INTERNET`.

No Swift, a classe e o que se usa dela levam `@objc public`, e a classe herda de `NSObject`:

```swift
import Foundation

@objc public class Saudacao: NSObject {
  @objc public static func para(_ nome: String) -> String { "Olá, \(nome)" }
}
```

```ts
import { Saudacao } from "./saudacao.swift";
const texto = Saudacao.para("Ana");
```

- **`struct`, genérico, `async` e função fora de classe do Swift não aparecem.** Ponha um método de classe por cima.
- **No Kotlin,** uma propriedade `nome` é `getNome()`, e o que é do `companion object` precisa de `@JvmStatic`.
- **Mudar um tipo no Swift ou no Kotlin para a compilação** do TypeScript que o usa.

## O caminho contrário: Swift e Kotlin chamando o TypeScript

```ts
// cart.ts
export function total(precos: number[]): number { return precos.reduce((soma, preco) => soma + preco, 0); }
```

```bash
bunx ntsc compile cart.ts -o cart.dylib --artifact=shared --module=Cart
```

```swift
import Cart
let soma = Cart.total([10, 20.5])
```

No Android, `--module=com.exemplo.Cart` gera o objeto Kotlin, usado como `Cart.total(doubleArrayOf(10.0, 20.5))`. Atravessam textos, números, booleanos, bytes e listas de
números ou de textos, sempre copiados.

## Referência

Todas as regras e o que ainda fica de fora: [`apple:`](../../packages/ts-native-compiler/src/features/apple/README.md),
[`android:`](../../packages/ts-native-compiler/src/features/android/README.md), [`c:`](../../packages/ts-native-compiler/src/features/c/README.md) e
[`--module`](../../packages/ts-native-compiler/src/features/exports/README.md). Como a vista e a página chegam juntas à tela:
[TS_NATIVE_UI_API_FLOW.md](../reference/TS_NATIVE_UI_API_FLOW.md).
