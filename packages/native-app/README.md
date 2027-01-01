# native-app

O app diante do sistema, em macOS, Windows, Android e iOS, só em TypeScript. Cada assunto é um subcaminho: quem não o importa não leva nada dele.

| importar de | o que dá |
| --- | --- |
| `native-app` | `openLink(endereço)`, `quitApp()` (no iOS lança: um app não se encerra) |
| `native-app/storage` | `dataFolder(id?)`, `openStore(nome, id?)`, `deleteStore(nome, id?)`, `createKv({ id, appId? })`, `existsKv(id, appId?)`, `deleteKv(id, appId?)` |
| `localStorage`, `sessionStorage` | sem import, como no navegador |
| `native-app/activity` | `isActive()`, `onActiveChange(fn)` |
| `native-app/links` | `onLink(fn)`: os endereços `meuapp://...` do app |
| `native-app/files` | `privateFolder(id?)`, `fileAt(pasta, nome)`, `atEnd(fn)`: um arquivo na pasta do app, sem o armazenamento |
| `native-app/win32` | só Windows: `childWindow`, `destroyWindow`, `sendMessage`, `enableWindow`, `onControl`, para um `nativeView` |

```ts
import { openStore } from "@meedwire/native-app/storage";
import { onActiveChange } from "@meedwire/native-app/activity";
import { onLink } from "@meedwire/native-app/links";

const settings = openStore("settings");              // lê o arquivo inteiro aqui
const theme = settings.read("theme") ?? "light";     // da memória
settings.write("theme", "dark");                     // já no arquivo quando a chamada volta
onActiveChange((active: boolean): void => { /* parar ou retomar o que é periódico */ });
onLink((address: string): void => { /* "meuapp://pedido/7" */ });
```

## Armazenamento

**Não é lugar de segredo**: o arquivo é texto puro na pasta do app. Senha, token e chave vão em `native-secrets`.

- A pasta: `~/Library/Application Support/<id>` (macOS), `%APPDATA%\<id>` (Windows), `filesDir` do app (Android), `Library/Application Support` do app (iOS),
  `$XDG_DATA_HOME/<id>` ou `~/.local/share/<id>` (Linux, só o armazenamento). O id é o do app (`ts-native.json`); um programa de terminal passa o seu
  (`openStore("x", "com.empresa.programa")`), e sem nenhum a chamada lança.
- Cada mudança acrescenta só a chave que mudou, na própria chamada: um processo morto não a perde. `flush()` faz o `fsync`, contra queda de energia (no macOS e no iOS não é garantia: ver `native-kv`),
  e é chamado sozinho quando o app deixa a frente e quando o processo termina por `exit`.
- `remove` tira a chave, e os bytes ficam no arquivo até ele ser refeito: `store.trim()` o refaz na hora e apaga também o `.json` das versões antes da 0.0.6 (sair da conta, por exemplo). `deleteStore` apaga tudo.
- `openStore` guarda textos. `createKv` guarda também número, booleano, bytes e objeto conferido, com a API do `react-native-mmkv` sem os hooks: o contrato está
  no `README.md` de `native-kv`.
- O que não se entende no fim de um arquivo vai para `<arquivo>.bad`, e o que veio antes fica.
- A escrita é na thread do programa, e um valor é gravado inteiro: para uma coleção, use uma chave por documento.
- No Android, abra de um componente ou evento, não no topo de um módulo.

## `localStorage` e `sessionStorage`

Basta o pacote nas dependências do app (o `init` já o põe): os nomes existem sem import, com `getItem`, `setItem`, `removeItem`, `clear`, `key(i)` e `length`. Quem não os escreve não leva nada deles.
Para o editor: `"types": ["app", "@meedwire/native-app/globals"]` no `tsconfig.json`.

- `localStorage` fica em `local.storage`, na pasta do app, à parte dos `createKv` e `openStore`. Cada `setItem` já está no sistema quando volta. `sessionStorage` fica só na memória.
- `localStorage.tema` e `localStorage["tema"]` não compilam, nem `"tema" in localStorage` ou `Object.keys(localStorage)`: use os métodos.
- É da janela do app, como na web: no processo que o sistema abre para o segundo plano (macOS e Windows), e num segundo processo do app, ele lança e diz o que usar.
- O que difere do navegador está em `KNOWN_ISSUES.md` §755.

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
