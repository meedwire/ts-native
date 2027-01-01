# Como usar

## Preparar a máquina

[Bun](https://bun.sh) 1.3 ou mais novo, sempre. Depois, só o do sistema para onde vai compilar:

| Para | Precisa de |
| --- | --- |
| macOS | Xcode |
| Android | JDK 17, Gradle e o NDK |
| Windows, compilando de outro sistema | Zig |

Os pacotes estão no npm, e o projeto é criado por eles. A partir de uma cópia do repositório também dá: `bun install` nela e, no lugar de `bunx @meedwire/ts-native@latest`,
`bun packages/ts-native/src/index.ts`, com `--dir` para a pasta onde o projeto nasce.

## Um programa

```bash
bunx @meedwire/ts-native@latest init meu-programa
```

`src/main.ts`:

```ts
import { console } from "native:console";
import { createServer } from "native:http";

const server = createServer((request, response) => { response.end(`você pediu ${request.url}\n`); });
server.listen(8080, () => { console.log("em http://localhost:8080"); });
```

```bash
bun run start    # compila e roda
bun run build    # deixa o binário em dist/
```

O projeto tem só código, `package.json`, `tsconfig.json` e `ts-native.json`. Quem sabe compilar é o pacote `@meedwire/ts-native`; atualizar o pacote atualiza a forma de construir.

O que lembrar:

- **Importe o que usa.** `console`, `Map`, `Set`, `JSON`, temporizadores, `performance` vêm de `native:console`, `native:map`, `native:set`, `native:json`,
  `native:timers`, `native:performance`. É isso que mantém o binário pequeno. Se faltar, o erro diz a linha a escrever.
- **`await` no topo do módulo** funciona como no Node: quem importa o módulo espera, e os outros rodam enquanto isso.
- **`-O2` para entregar.** O padrão, `-O0`, compila mais depressa.
- **É TypeScript de verdade, menos o que afrouxa os tipos.** Classes (com `implements`, `abstract` e genéricas), `enum`, `async`, desestruturação e `Map` em
  pares (`for (const [chave, valor] of mapa)`) funcionam como você espera. `any`, cast de `unknown` e objeto com chave que muda são recusados: use `Map`.
  Uma classe com `[Symbol.iterator]()` e uma função geradora (`function*`) entram em `for...of`, espalhamento e desestruturação, e `async function*` entra em `for await`.
- **Pacote do npm em JavaScript não entra.** O compilador lista, com arquivo e linha, o que o impede, e a saída é uma versão em TypeScript. `otpauth` já está em `packages/`, e a API do TanStack Query é o [`native-query`](query.md).

## Um app

```bash
bunx @meedwire/ts-native@latest init meu-app --template app --platform macos,android
```

```tsx
import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";

const total = signal(0);

export default function App(): UINode {
  return <button className="contar" onClick={() => total.set(total.get() + 1)}>{total}</button>;
}
```

```bash
bun run macos      # compila e abre
bun run android    # compila, instala e abre no aparelho ligado
bun run dev        # abre e troca o código a cada arquivo salvo
```

Compilar um app inteiro leva de segundos a minutos, e o terminal diz em que ponto está. A porcentagem aparece da segunda vez em diante, porque vem do tempo da última:

```
[ntsc] gerando o código · 62% · 1204 de 5014 funções · 41 s
```

- Um sinal posto direto no JSX (`{total}`) refaz só aquele texto. Lido com `.get()` no corpo de um componente, refaz o componente.
- Troque o valor, não o altere: `lista.set([...lista.get(), novo])`. Um `push` dentro do sinal não avisa a tela.
- O CSS é CSS: flex, grid, `position: sticky`, transições, filtros, `@media`. Onde o resultado difere do Chrome, é defeito nosso.
- `title`, `id`, `version`, `icon`, `scheme` (o endereço próprio, `meuapp://`) e as permissões do Android ficam no `ts-native.json`: [TS_NATIVE_CLI.md](../reference/TS_NATIVE_CLI.md).

Um app de mais de uma tela põe uma página por arquivo em `app/`: [Rotas](routes.md).

## A barra do app

`<AppBar>` é a faixa de cima da janela, pintada pelo CSS do app. O sistema só ocupa o pedaço dele, e o conteúdo fica com o resto:

```tsx
import { AppBar, WindowControls } from "@meedwire/ts-native-ui";
import { systemBars } from "@meedwire/ts-native-ui/system-bars";

<AppBar className="topo">
  <b>Pedidos</b>
  <input placeholder="Buscar" />
  <WindowControls />
</AppBar>
```

| | O que o sistema tem na faixa | O que o app faz |
|---|---|---|
| Windows | nada | `<WindowControls />` desenha minimizar, maximizar e fechar; o vazio da faixa arrasta a janela |
| macOS | os três botões | o conteúdo começa depois deles; o vazio arrasta |
| Android e iPhone | relógio e sinais | a cor da faixa segue até atrás deles, e eles ficam claros ou escuros conforme a cor |

- `<AppBar side="bottom">` é a das abas no celular: a cor segue até atrás da linha de gestos.
- `systemBars.hide()` e `show()` tiram e devolvem as barras do celular; aceitam `"status"` ou `"navigation"`. Nos computadores não fazem nada.
- `appWindow`, de `ts-native-ui/app-window`, minimiza, maximiza e fecha a janela por código. No celular não faz nada.
- No Windows, deixe a faixa sem `padding` à direita: com a janela cheia, o canto da tela é o fechar.
- Para manter a barra original da janela e só pintá-la, use `<AppBar system title="Pedidos" className="topo" />`: a cor é o `background` da classe e o texto fica claro ou escuro pelo
  contraste. Windows 11 e Mac aceitam qualquer cor; o Windows 10 só tem a clara e a escura. No celular pinta só atrás do relógio. Ela não leva nada dentro.
- Dê à faixa uma `background-color`: um degradê sozinho não continua atrás do relógio. Quem não usa `<AppBar>` continua com a barra do sistema.

## Falar com o sistema

As classes da Apple e do Android são importadas no TypeScript, já com os tipos:

```ts
import { activity } from "android:app";
import { Vibrator, VibrationEffect } from "android:android.os";

export function avisar(): void {
  activity.getSystemService(Vibrator)?.vibrate(VibrationEffect.createOneShot(40, VibrationEffect.DEFAULT_AMPLITUDE));
}
```

Eventos do sistema, permissões, componentes nativos dentro da página e código que já existe em Swift ou Kotlin têm capítulo próprio:
[Falar com o sistema e componentes nativos](native.md).

## Tirar trabalho da tela

```ts
import { background, parallel } from "native:threads";

const resumo = await background(() => resumir(pedidos));             // uma conta, em outro núcleo
const linhas = await parallel(arquivos, (arquivo) => ler(arquivo));  // uma lista, em todos eles
```

Leve para outra thread o que passa de um ou dois milissegundos: abaixo disso, a cópia pode custar mais do que a conta.

## Saber do que falhou e do que travou

```ts
import { onError, onStall, takeWork } from "@meedwire/ts-native-ui";

onError((erro, onde, linha) => { registrar(`${onde} ${linha}: ${String(erro)}`); });
onStall(250, (ms) => { registrar(`a tela parou por ${Math.round(ms)} ms`); });

const { frames, slow, stuck, longest } = takeWork();
```

- **`onError`** recebe o que o app lançou e ninguém tratou, e o app continua aberto. `onde` diz de onde veio: `"event"` (um toque ou tecla), `"promise"` (com o arquivo e a linha em
  `linha`), `"timer"` ou `"frame"`. Depois de um erro em `"frame"`, durante o desenho, o programa termina: guarde ali o que não pode se perder. O que ele devolve cancela a inscrição.
- **`onStall`** avisa, quando acaba, cada trabalho da tela que durou pelo menos o tempo pedido. Só o último ouvinte vale.
- **`takeWork`** conta desde a última chamada: os quadros, os de mais de 34 ms (`slow`), os trabalhos de mais de 250 ms (`stuck`) e o mais longo, em milissegundos.

Medir custa duas leituras do relógio por quadro. Nada é enviado a lugar nenhum: `registrar` é uma função sua.

## Testar

- **Programa:** `native:test` tem `describe`, `it` e `expect`; o teste é um programa compilado, que sai com 1 quando algo falha.
- **Tela:** uma cena monta a página sem janela, toca, digita e confere posição, texto e cor: [SCENE_TEST_API.md](../reference/SCENE_TEST_API.md).
- **Igual à web:** `bun run test:ui-chrome <exemplo>`, dentro do repositório, compara cada elemento com o Chrome.

## Onde roda

| | Programa | Tela |
| --- | --- | --- |
| macOS arm64 | sim | sim |
| Android arm64 | sim | sim |
| Windows x64 | sim | sim |
| Linux arm64 e x64 | sim | não |
| iOS arm64 | compila; não testado num aparelho | no simulador; não testado num aparelho |

### iOS

`ts-native run --platform=ios` constrói e abre no simulador, num Mac com o Xcode: o que estiver ligado, ou o de `IOS_SIMULATOR` (nome ou número).

No Android, `ts-native build --platform=android --release` assina com a chave de teste, que serve para medir. Para publicar, aponte `NTUI_ANDROID_SIGNING` para um arquivo **fora do projeto** com
`storeFile`, `storePassword`, `keyAlias` e `keyPassword`. Uma versão nova só instala por cima da anterior com a mesma chave: escolha-a antes da primeira.

`ts-native build --platform=ios --device` faz o mesmo app para um iPhone, em `dist/ios/<nome>.app`, **sem assinatura**: o aparelho recusa um app assim. O `ts-native` não
usa a sua conta da Apple. Com um certificado de desenvolvimento e um perfil (`.mobileprovision`) do `id` do app, criados por você no site da Apple ou no Xcode, os passos
do sistema são estes (não testados aqui):

```sh
cp perfil.mobileprovision "dist/ios/App.app/embedded.mobileprovision"
codesign --force --sign "Apple Development: ..." --entitlements direitos.plist "dist/ios/App.app"
xcrun devicectl device install app --device <aparelho> "dist/ios/App.app"
```

`direitos.plist` é o `Entitlements` que está dentro do perfil (`security cms -D -i perfil.mobileprovision`).

O que já se sabe que falta ou diverge: [os desafios](challenges.md) e [KNOWN_ISSUES.md](../reference/KNOWN_ISSUES.md).
