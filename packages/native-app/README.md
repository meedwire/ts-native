# native-app

O app diante do sistema, em macOS, Windows, Android e iOS, só em TypeScript. Cada assunto é um subcaminho: quem não o importa não leva nada dele.

| importar de | o que dá |
| --- | --- |
| `native-app` | `openLink(endereço)`, `quitApp()` (no iOS lança: um app não se encerra) |
| `native-app/storage` | `dataFolder(id?)`, `openStore(nome, id?)` |
| `native-app/activity` | `isActive()`, `onActiveChange(fn)` |
| `native-app/links` | `onLink(fn)`: os endereços `meuapp://...` do app |

```ts
import { openStore } from "@meedwire/native-app/storage";
import { onActiveChange } from "@meedwire/native-app/activity";
import { onLink } from "@meedwire/native-app/links";

const settings = openStore("settings");              // lê o arquivo inteiro aqui
const theme = settings.read("theme") ?? "light";     // da memória
settings.write("theme", "dark");                     // grava depois desta volta
onActiveChange((active: boolean): void => { /* parar ou retomar o que é periódico */ });
onLink((address: string): void => { /* "meuapp://pedido/7" */ });
```

## Armazenamento

**Não é lugar de segredo**: o arquivo é texto puro na pasta do app. Senha, token e chave vão em `native-secrets`.

- A pasta: `~/Library/Application Support/<id>` (macOS), `%APPDATA%\<id>` (Windows), `filesDir` do app (Android), `Library/Application Support` do app (iOS). O id é o do app (`ts-native.json`); um programa de
  terminal passa o seu (`openStore("x", "com.empresa.programa")`), e sem nenhum a chamada lança.
- `write` e `remove` mudam a memória na hora; o arquivo é escrito uma vez depois da volta, ao lado, sincronizado e renomeado por cima. `flush()` escreve já.
- Também é escrito quando o app deixa a frente e quando o processo termina por `exit`. Um processo morto à força entre a gravação e a volta seguinte perde essa gravação.
- Um arquivo que não se lê inteiro é renomeado para `<nome>.bad-<ms>` e o armazenamento começa vazio.
- A escrita é na thread do programa: guarde o que é pequeno (preferências, estado da tela), não um banco de dados.
- No Android, abra de um componente ou evento, não no topo de um módulo.

## Primeiro plano

`isActive()` diz se o app é o da frente: a janela ativa no macOS e no Windows, a Activity visível e em uso no Android, o app em uso no iOS (uma ligação e a Central de Controle o tiram da frente). `onActiveChange` avisa só as mudanças e devolve
a função que desliga.

## Endereços do app

O build recebe o esquema (`"scheme": "meuapp"` no `ts-native.json`) e gera o registro: `CFBundleURLTypes` no
`Info.plist` (macOS e iOS), o `intent-filter` no Android. No Windows o app se registra em `HKCU` na primeira chamada de `onLink`.

- O endereço vem de fora: qualquer página pode abrir um. Trate como entrada não confiável; `onLink` só entrega o que tem forma de endereço, sem espaço nem controle.
- Um endereço que chega antes de alguém ouvir espera. Num app sem esquema, `onLink` aceita ouvir e nada chega.
- macOS: chega ao app **aberto**; o que abriu o app não é entregue. Android: chega o que **abriu** o app; com ele aberto, o sistema só o traz à frente.
  iOS: chegam os dois. Windows: chega o que abriu o processo; com o app aberto, abre outro. Ver `KNOWN_ISSUES.md`.
