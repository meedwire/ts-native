# `ts-native` — criar e conduzir um projeto

`ts-native` é o bin de alto nível do compilador (`packages/ts-native/`). Ele
cria um projeto, compila por plataforma, abre o app e, quando necessário, entrega
o host da plataforma para dentro do projeto:

```
ts-native create-rn-module <nome> [--platforms=android,ios,windows,macos]
ts-native prepare-rn-module
ts-native init <nome> [--template lib|app] [--platform macos,linux,windows,android,ios] [--dir <pasta>] [--no-install]
ts-native build [--platform a,b] [-O0|-O1|-O2]
ts-native run   [--platform macos|android|windows] [--screenshot[=WxH]] [--no-launch] [--release]
ts-native dev   [--platform macos|android]
ts-native types
ts-native eject --platform macos|android
```

`ts-native types` escreve `native-modules.d.ts` na raiz do projeto: os tipos de `apple:`, `android:` e `c:` que ele importa, para o editor. Rode de novo ao importar
outra classe; o compilador não usa o arquivo. Fora da CLI: `bun cli.ts types <pasta> -o <arquivo.d.ts>`.

Num app com páginas em `app/`, escreve também `routes.d.ts`, ao lado de `app/`: os endereços das páginas. Com ele no projeto, `push("/ordres")`, `replace` e `<Link href>`
com um endereço que não existe não compilam, e o editor completa os que existem. Cada `build`, `run` e `dev` o põe em dia com os arquivos; apagar o arquivo volta a aceitar
qualquer texto. O endereço que só se conhece rodando (um link recebido, uma notificação) vai por `openPath(texto)`.

`ntsc compile` continua sendo a camada baixa (entry → assembly → binário). O
`ts-native` só orquestra: manifesto, plataformas, host, device.

## Duas decisões que explicam o resto

**1. O projeto não carrega toolchain.** Um projeto criado por `init` tem código,
`package.json`, `tsconfig.json` e `ts-native.json`. Nada de scripts de build,
nada de Gradle. Os `scripts` do `package.json` chamam
`ts-native ...` e mais nada. Quem sabe compilar, linkar e abrir o app é este
pacote — atualizou a versão dele, atualizou a forma de construir, sem migração
no projeto.

**2. O host de UI é o do motor.** O molde `app` não gera pasta de plataforma. Quem constrói é `packages/ts-native-ui-app/src/hosts.ts`, o mesmo código
que `scripts/run-example.ts` usa:

| sistema | host | o que sai |
| --- | --- | --- |
| macOS | `packages/ts-native-ui-macos/host/main.swift`, compilado com `swiftc` contra o módulo `NativeApp` do app | `dist/macos/<nome>.app` (o app é `Contents/Frameworks/app.dylib`) |
| Android | projeto Gradle `packages/ts-native-ui-android/host`; o que é do app entra por `-Pntui*` | APK em `dist/android/` |
| Windows | nenhum: a janela é código do motor dentro do mesmo programa | pasta `dist/windows/<nome>/` com o `.exe` e `resources/` |
| iOS | nenhum, pela mesma razão (`packages/ts-native-ui-ios/src/window.ts`) | `dist/ios/<nome>.app`, um executável só |

As fontes do motor e a pasta `assets` do app vão junto. Quando o host não basta (tema, serviços, janela), o `eject` traz a cópia para dentro do
projeto, e `hostDirFor` (`packages/ts-native/src/project.ts`) passa a preferi-la.

## Comandos

`build`, `run` e `dev` dizem em stderr em que etapa a compilação está: num terminal, uma linha que se reescreve, com porcentagem e tempo; fora dele, uma linha por etapa
([HOT_RELOAD.md](./HOT_RELOAD.md), "O andamento da compilação").

### `ts-native init <nome>`

Cria `<pasta-pai>/<nome>` a partir de um molde e roda `bun install`.

| flag | default | efeito |
| --- | --- | --- |
| `--template lib\|app` | `lib` | molde do projeto (ver abaixo) |
| `--platform <lista>` | plataforma do host | lista separada por vírgula; `darwin`/`osx` valem como `macos` |
| `--dir <pasta>` | `.` | pasta PAI onde `<nome>/` é criada |
| `--no-install` | — | não roda `bun install` (o passo entra em "próximos passos") |

- o nome tem de casar `^[A-Za-z_][A-Za-z0-9_-]*$`;
- pasta existente e não vazia é recusada (ignorando `.DS_Store`); pasta existente
  e vazia é aceita;
- plataforma sem host para o molde é recusada ANTES do primeiro `mkdir`: meia
  pasta na mão de quem chamou é pior que um erro;
- o `bun install` roda com `process.execPath` (o próprio bun que executa o
  comando), não com `bun` do PATH. Se falhar, o `init` avisa e segue — o projeto
  já está no disco e um `bun install` manual resolve;
- os "próximos passos" impressos no fim saem dos `scripts` do molde, não de uma
  lista fixa.

### `ts-native build`

Compila o projeto. Sem `--platform`, usa `platforms` do manifesto. Roda de
qualquer subpasta: o manifesto é procurado subindo a árvore até a raiz.

- `-O0` (default), `-O1`, `-O2` — a flag pode vir em qualquer posição;
- `--release` (vale para `run` também): no Android gera o app final, que não se abre por depuração; sem ela sai o de
  depuração. Os dois usam a chave de depuração desta máquina: a da loja é de quem publica;
- `--device`: no iOS, o app para um iPhone, sem assinatura; sem ela, o do simulador ([usar](../guide/using.md#ios));
- uma plataforma que falha não esconde as outras: as que deram certo são
  impressas com o caminho do artefato, e só no fim o comando falha listando as
  que quebraram;
- cada saída vem com `notes` — é ali que aparecem as imposições do alvo
  ("android só aceita biblioteca compartilhada", "o link do kit compila em -O2;
  -O0 foi ignorado", o comando de link exato quando falta o `zig`).

### `ts-native run`

| flag | default | efeito |
| --- | --- | --- |
| `--platform macos\|android\|windows\|ios` | plataforma do host | onde rodar (molde `app`) |
| `--screenshot[=WxH]` | `1280x832` | PNG headless, só macOS |
| `--no-launch` | — | constrói/instala sem abrir a janela |

**Molde `lib`:** constrói para o host e executa o binário, repassando o código de
saída. Só roda no host (`run --platform android` manda usar `build`), e exige
`"artifact": "executable"`.

**Molde `app`, macOS:** constrói o `.app` e abre. `--screenshot` desenha sem janela, com o próprio host (`--shot`), em `dist/macos/screenshot.png`.

**Molde `app`, Android:** escolhe o aparelho (`ANDROID_SERIAL`, senão o primeiro de `adb devices`), constrói o APK de debug, instala e abre a
Activity, achada no Kotlin do host pela classe que declara `nativeRenderFrame`.

**Molde `app`, Windows:** constrói de qualquer sistema; abrir, só no Windows. De outro sistema, copie a pasta para o PC.

**Molde `app`, iOS:** num Mac com o Xcode, abre no simulador de `IOS_SIMULATOR` (nome ou número), no que estiver ligado, ou no primeiro iPhone.

### `ts-native dev`

Abre o app e fica: cada arquivo salvo vai para o app aberto, sem perder o estado; o que não dá para trocar compila tudo de novo e reabre na mesma rota. Só o molde `app`. O app de
desenvolvimento tem outro nome e outro id (`.dev`) e fica em `dist/<plataforma>-dev`. No macOS, se nada mudou desde a última vez, ele abre na hora, com as mudanças de antes, e o compilador
se prepara atrás. Como funciona, tempos e limites: `HOT_RELOAD.md`.

### `ts-native eject --platform macos|android`

Copia o host do motor para `<projeto>/<plataforma>/`. Só existe para o molde `app`. Detalhes em
[`eject`](#eject-o-que-muda-e-o-que-fica).

### `ts-native update <keys\|publish\|status\|percent\|pause\|resume\|cancel>`

Publica uma versão do app pela rede, acompanha cada aparelho, pausa e cancela. `publish` e `cancel` só agem com `--send`. Tudo em [APP_UPDATES.md](APP_UPDATES.md).

## O manifesto `ts-native.json`

Escrito pelo `init`, lido por `build`/`run`/`eject`. É ele que marca a raiz do
projeto.

| campo | obrigatório | valor |
| --- | --- | --- |
| `name` | sim | nome do projeto; vira nome de artefato, de produto CMake e segmento de `applicationId` no `eject` |
| `template` | sim | `lib` ou `app` |
| `entry` | sim | entry relativa à raiz (`src/main.ts` no `lib`, `ui.tsx` no `app`) |
| `platforms` | sim | lista não vazia; default de `build` |
| `artifact` | só `lib` | `executable` (default) ou `shared` |
| `title` | só `app` | o nome sob o ícone; sem ele, `name` |
| `id` | só `app` | como os sistemas conhecem o app (`com.empresa.app`); sem ele, `dev.tsnative.<nome>`. Trocar o `id` de um app já instalado faz dele outro app |
| `version` | só `app` | `1.2.3` (default `1.0.0`): vai para o Info.plist, para `versionName`/`versionCode` (1.2.3 → 1002003) e para as propriedades do `.exe` |
| `icon` | só `app` | um PNG quadrado (1024 px): `packages/ts-native-ui-app/src/icon.ts` faz dele o `.icns`, os recursos do `.exe`, os `mipmap` do Android e os PNG do iOS. Ou um por sistema: `{ "default": "icon.png", "windows": "icon-windows.png" }`, com `windows`, `macos`, `android` e `ios`; quem não está escrito usa o `default`, e sem ele o build daquele sistema para com erro |
| `scheme` | só `app` | `meuapp`: os endereços `meuapp://...` abrem o app; quem os ouve é `native-app/links` |
| `android` | só `app` | `permissions`: o que o app pede ao Android, com o nome inteiro (`["android.permission.CAMERA"]`). Ver [Permissões do Android](#permissões-do-android) |
| `macos` | só `app` | `menuBar: { symbol, width, height }`: o app vira um ícone da barra de menus (nome do SF Symbols) com a página num painel, sem janela nem ícone no Dock. `sign`: identidade do `codesign --sign`; sem ela a assinatura é avulsa, e o sistema volta a perguntar pelo Chaveiro a cada build |
| `updates` | só `app` | `{ "url", "channel" }`: o app se atualiza pela rede. No Windows o build põe o lançador em `<Nome>.exe` e o programa em `app/`. Ver [APP_UPDATES.md](APP_UPDATES.md) |

Um campo fora desta tabela é erro, com o nome dele: ignorado, um campo mal escrito pareceria valer.

### Permissões do Android

```json
"android": { "permissions": ["android.permission.CAMERA", "android.permission.VIBRATE"] }
```

- O `build` escreve um `<uses-permission>` para cada uma no manifesto do app. Nome que a API 35 não tem é erro, com a sugestão quando dá para saber qual seria.
- **`android.permission.INTERNET` entra sozinha** quando o programa usa `fetch`, `WebSocket`, `EventSource` ou importa `native:net`, `http`, `https`, `http2`, `tls`,
  `dgram` ou `dns`. Só tipos, com a palavra `type` (`import type`), não contam. Rede feita por uma classe de `android:` ou por um `.kt` do projeto não é vista: declare.
- Sem rede e sem declaração, o app não pede nada.
- Declarar não pergunta à pessoa: as permissões "perigosas" (câmera, localização) ainda precisam do pedido em
  tempo de execução, com `activity.requestPermissions`: [exemplo](../guide/native.md#permissões-do-android). A resposta não chega como evento.
- `maxSdkVersion`, `<uses-feature>` e permissões de outros fabricantes pedem `eject`.

Nomes de plataforma são os do usuário (`macos`); viram os do compilador
(`darwin`) só na fronteira com o `cli.ts`. `artifact` é um pedido, não uma
garantia: Android e iOS são sempre `shared`, e o `build` diz na nota quando o
pedido não valeu.

## O que cada molde gera

### `lib` — código sem UI

```
src/main.ts          entry: fibonacci(10) impresso via native:console
src/native-env.d.ts  <reference types="@meedwire/ts-native-types" />
tsconfig.json        extends "@meedwire/ts-native-types/tsconfig.json"
.gitignore
README.md
package.json         scripts: build = "ts-native build", start = "ts-native run"
ts-native.json       artifact: "executable"
```

Plataformas: `macos`, `linux`, `windows`, `android`, `ios`. Sem dependências de
runtime; `typescript` e `ts-native-types` entram como devDependencies para o
editor e o `bunx tsc`.

### `app` — UI com ts-native-ui

```
ui.tsx                                        contador com `signal`
app.css                                       estilo (fonte do sistema, sem @font-face)
tsconfig.json                                 uma linha: extends "@meedwire/ts-native-ui/app.tsconfig.json"
.gitignore
README.md
package.json    dependencies: { "@meedwire/ts-native-ui", "@meedwire/ts-native-ui-app" }
                scripts: build + uma por plataforma (`ts-native run --platform <p>`)
ts-native.json
```

Plataformas: `macos`, `android` e `windows`. As outras são recusadas com mensagem: não há janela para elas; para código sem UI, `--template lib`.

- **Duas dependências.** `ts-native-ui` é o que o código importa. `ts-native-ui-app` declara `nativeCompiler.virtualModuleProvider`: é ele que monta o
  programa do app, e sem ele o programa sai só com runtime. Ver [a trava do app vazio](#a-trava-do-app-vazio).
- **`app.tsconfig.json`** traz tudo o que um app precisa: `jsxImportSource`, os tipos de `native:*` e os de `*.css`. Com
  `jsxImportSource`, um `.tsx` não importa o runtime do JSX: o compilador faz isso (`pipeline/jsx-runtime-import.ts`).

O que o app pede ao sistema está em `native-clipboard` (área de transferência), `native-secrets` (segredos), `native-file-picker` (escolher arquivos) e `native-app` (links, sair): ver [NATIVE_INTEROP](NATIVE_INTEROP.md).

## Plataforma × molde

| plataforma | molde `lib` | quem linka | molde `app` |
| --- | --- | --- | --- |
| `macos` | `dist/macos/<nome>` (executável) ou `dist/macos/lib<nome>.dylib` | `cli.ts` (clang); só a partir do macOS | `.app` |
| `android` | `dist/android/arm64-v8a/lib<nome>.so` (sempre shared) | clang do NDK, via `ts-native-module-kit` (`-O2` fixo) | APK de debug pelo Gradle do host |
| `ios` | `dist/ios/lib<nome>.dylib` (sempre shared, arm64) | `xcrun` pelo `cli.ts`; exige Xcode com SDK `iphoneos` | **recusado** (não há host de UI) |
| `windows` | `dist/windows/<nome>.exe` ou `.dll` (x86_64) | `zig cc -target x86_64-windows-gnu`, via `ts-native-module-kit` (`-O2` fixo) | pasta com o `.exe` e `resources/` |
| `linux` | `dist/linux/<nome>` ou `dist/linux/lib<nome>.so` | host Linux: `cli.ts`. Fora dele: cross com `zig cc -target <arch>-linux-gnu` | **recusado** (não há host de UI) |

**Linux, estado real (2026-12-11).** O executável montado num host Linux liga com a CRT e a libc padrão e foi
executado de verdade em arm64 musl (KNOWN_ISSUES §63). O runtime Linux cobre `process`, `os`, rede (TCP), timers,
`native:fs` e `native:child_process`; estes dois só foram medidos em arm64, e em x86_64 o `stat` do `native:fs` lança. Pelo `cli.ts` do compilador, um Mac com `zig` liga x86_64 e
arm64 com o musl (KNOWN_ISSUES §510). O x86_64 só foi executado pelo Rosetta, sobre um kernel arm64; a glibc não foi executada.

Sem `zig` no PATH (ou `ZIG=<caminho>`), Windows e Linux param no assembly: o
`build` devolve o `.s` e imprime na nota o comando de link EXATO — o mesmo que
ele próprio rodaria, montado no mesmo lugar, para a nota não contar uma história
diferente do build.

O executável Linux cross-linkado foi verificado ESTATICAMENTE (`file` reconhece
o ELF do alvo); ele não foi executado num host Linux nesta rodada. O cross
deliberadamente NÃO copia o `-nostdlib` do `cli.ts` — ver a entrada 63 em
[KNOWN_ISSUES](KNOWN_ISSUES.md).

Ferramentas por alvo: Xcode (host macOS), `gradle` + JDK 17 e `adb`
(Android), NDK (`ANDROID_NDK_HOME` ou `ANDROID_HOME`), `zig` (Windows/Linux). Quando `JAVA_HOME` não está escolhido, o
`gradle` do Android recebe o JDK 17 do sistema
(`/usr/libexec/java_home -v 17`): o Kotlin embarcado no Gradle 8.14 nem consegue
parsear uma versão "26.0.1" e o build morre com um `IllegalArgumentException` que
não diz nada.

## `eject`: o que muda e o que fica

`eject` copia o host para `<projeto>/<plataforma>/` sem reescrever nada: o que é do app chega por fora (argumentos no macOS, `-P` no Gradle). No
Android, a cópia ganha esses valores no fim do `gradle.properties` (`ntuiCompiler`, `ntuiEntry`, `ntuiAppId`, `ntuiAppName`, `ntuiPermissions`), para abrir no Android
Studio e construir sem o `ts-native`. Não entram: `build/`, `.gradle/`, `.cxx/`, `.idea/`, `.kotlin/`, `local.properties`, `.DS_Store`.

- No Windows e no iOS não há o que copiar: a janela é código do motor.
- O pacote Kotlin da Activity não muda; o `applicationId` é do projeto. Por isso a Activity é aberta com o pacote escrito por extenso.
- `eject` recusa quando a pasta já existe: copiar por cima apagaria as mudanças.

## Como o projeto acha o compilador

Pelas dependências, como qualquer pacote. `@meedwire/ts-native` traz `node_modules/.bin/ts-native`, o compilador e as ferramentas; o `init` escreve cada
pacote de uma de duas formas (`packages/ts-native/src/dependency.ts`):

- o CLI está dentro de um `node_modules`: a versão dele mesmo;
- o CLI roda de um checkout deste repositório: `link:<caminho do pacote>`, relativo sempre que possível. O pacote linkado usa as dependências do
  próprio checkout, então o checkout precisa de um `bun install`.

Nada no compilador nem no CLI procura "a raiz do repositório": um arquivo de outro pacote é achado pelo `package.json` do dono
(`packages/ts-native-ui-app/src/packages.ts`).

Para provar uma instalação de verdade, sem registro: `bun run check:install` empacota tudo, instala numa pasta fora do repositório, cria os dois
moldes e compila.

## A trava do app vazio

Antes, um `.tsx` com CSS compilado sem nenhum provedor de módulos virtuais
produzia um binário de ~120KB, `Built:` impresso, exit 0 — e nada na tela. O
compilador não tinha como saber, sozinho, que aquele arquivo era um app.

Hoje `collectMissingVirtualModuleProviderErrors`
(`packages/ts-native-compiler/src/pipeline/virtual-modules.ts`) falha a compilação quando
NENHUM provedor foi descoberto e um destes sinais está presente:

- algum arquivo do programa importa um `.css` (só um provedor consome CSS);
- a entry é `.tsx`/`.jsx` com JSX cujo runtime vem de um PACOTE. Runtime JSX
  relativo é factory própria e não precisa de provedor nenhum.

O erro nomeia o `package.json` consultado (é dele, e só dele, que saem as
`dependencies`/`devDependencies` varridas) e diz o que fazer:

```
[compile] [virtual-module] nenhum provedor de modulos virtuais foi descoberto, mas <motivo>.
  package.json consultado: <caminho>
  ...
  JSX com factory propria, sem provedor: NTSC_ALLOW_NO_PROVIDER=1 desliga esta trava.
```

`NTSC_ALLOW_NO_PROVIDER=1` é a válvula (valores `0` e vazio não desligam).
Feature: `virtual_module_provider_required`; fixture
`fixtures/checks/virtual-modules/no_provider_jsx_css/index.tsx`.

## Resolução dos pacotes do framework

A resolução de módulos do compilador
(`packages/ts-native-compiler/src/pipeline/workspace-modules.ts`) é `node_modules` puro
mais um mapa de workspaces montado a partir da raiz do projeto; ela NÃO lê
`paths` do tsconfig do projeto. Os fontes do framework importam uns aos outros
por nome (`ts-native-ui-engine` importa `ts-native-ui`) e são lidos
pelo caminho REAL, dentro do checkout do compilador. Um `link:` no projeto não
resolve isso sozinho: o link só vale para quem importa a partir da pasta do
projeto. Um pacote que o próprio projeto tem em `workspaces` vale no lugar de um
instalado com o mesmo nome: é assim que se usa o fork de um pacote do npm
([ARCHITECTURE.md](ARCHITECTURE.md#pacote-do-npm-que-não-compila)).

O `init` NÃO escreve `"workspaces"` no `package.json` do projeto — o projeto
externo não deve precisar declarar a estrutura interna do compilador. Para isso
valer, os pacotes do workspace do próprio compilador têm de servir de fallback de
resolução por nome; essa correção está sendo feita em
`packages/ts-native-compiler/src/pipeline/workspace-modules.ts` /
`external-features.ts` nesta mesma rodada. Se um `build` do molde `app` falhar
com dezenas de erros de TS Native Strong porque `UINode` e amigos viraram `any`,
é este o ponto: confira se a correção está no checkout antes de procurar em outro
lugar.

## Defeitos que atingem projeto novo

Registrados com repro em [KNOWN_ISSUES.md](KNOWN_ISSUES.md):

- Linux executável do `cli.ts` sai com `e_entry = 0` (`-nostdlib` + entry `start`);
  o `ts-native build` contorna linkando com a CRT normal;
- `--platform=linux --artifact=shared` não linka (`_itoa_buf` sem `.hidden`,
  `R_AARCH64_ADR_PREL_PG_HI21 ... recompile with -fPIC`);
- `String(x)` não resolve e `(x).toString()` miscompila; `"" + x` funciona;
- `align-items: center` não encolhe item de largura automática;
- `native:net` não tem transporte real (registry em processo);
- não há host de UI para Linux.

## Próximos passos honestos

- **Host de UI para Linux.** Hoje `init --template app` recusa
  essa plataforma porque não existe código de host no repositório — não é
  limitação de CLI.
- **Transporte de `native:net`.** Enquanto `Server`/`Socket` usarem o registry em
  processo, um servidor "escuta" no nada. Por isso o molde `lib` não promete rede.
- **Ícone no `eject` do Android.** O `ts-native build` passa o ícone à cópia; o Android Studio sozinho mostra o do sistema.
- **Executar o ELF cross-linkado num host Linux.** Hoje a evidência é estática.
- **`bun link` do checkout** como caminho documentado para `ts-native` global,
  com verificação.

## Módulos React Native

`create-rn-module` cria o molde `rn-module`, com API inferida de funções TypeScript,
integração gerada e builds Apple/Android/Windows dentro do tooling. Veja o contrato,
uso, alvos e validação em [RN_MODULES.md](RN_MODULES.md).
