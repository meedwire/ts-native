# Pacotes

O nome da pasta é o nome do pacote. São quatro famílias, e a dependência só desce.

## `ts-native-ui*`: o framework de UI

| Pacote | O que é |
| --- | --- |
| `ts-native-ui` | o que um app importa: sinais, JSX, elementos, navegação |
| `ts-native-ui-react` | O que um app importa de `react` (hooks, contexto, `memo`, tipos), para migrar um app React que já existe; o núcleo não depende dele |
| `ts-native-ui-query` | O que um app importa de `@tanstack/react-query` (hooks e provider), sobre `native-query` e `ts-native-ui-react` |
| `ts-native-ui-react-native` | View, Text, Pressable, ScrollView, FlatList, Image, TextInput e Modal, para migrar um app React Native que já existe; o núcleo não depende dele |
| `ts-native-ui-store` | O que um app importa de `zustand`: `create`, `useStore`, `useShallow` e `createWithEqualityFn`, sobre `native-store` e os hooks de `ts-native-ui-react` |
| `ts-native-ui-engine` | o motor: árvore, estilo, layout, pintura e entrada (`src/box-tree/`) |
| `ts-native-ui-css` | leitura do CSS |
| `ts-native-ui-gpu` | o renderer: quads, atlas de letras e imagens |
| `ts-native-ui-app` | monta o app: o programa, as fontes, o ícone e o pacote de cada sistema. É a dependência que faz de um projeto um app |
| `ts-native-ui-android`, `ts-native-ui-ios`, `-macos`, `-windows` | a janela de cada sistema |
| `ts-native-ui-test` | testes de cena, sem janela |
| `ts-native-ui-updates` | a atualização do app pela rede como um sinal: olhar, baixar só o que mudou, reabrir na versão nova (`documentation/reference/APP_UPDATES.md`) |

## `native-*`: bibliotecas para qualquer programa ts-native

| Pacote | O que é |
| --- | --- |
| `native-app` | o próprio app diante do sistema: abrir um link, encerrar, a pasta de dados e o armazenamento chave -> texto, primeiro plano e endereços do app, cada assunto num subcaminho |
| `native-axios` | a API do axios 1 sobre `fetch`, com o corpo conferido contra o tipo pedido ([guia](../documentation/guide/axios.md)) |
| `native-background` | com o app fechado, como na web: service worker (`sync`, `periodicSync`), `BroadcastChannel` e `navigator.locks`; e um serviço que fica ligado. Android, iOS, macOS e Windows ([guia](../documentation/guide/background.md)) |
| `native-clipboard` | a área de transferência |
| `native-image` | PNG e JPEG de bytes para RGBA e de volta, redimensionar e recortar |
| `native-file-picker` | a janela do sistema para escolher arquivos: nome, tipo, tamanho e bytes |
| `native-query` | dados do servidor em cache, com a API do TanStack Query 5: consultas, observadores, mutações |
| `native-kv` | valores por chave num arquivo que só cresce com o que mudou: texto, número, booleano, bytes e objeto conferido, por caminho; o app o usa por `native-app/storage` |
| `native-firebase` | login, Firestore e Realtime Database do Firebase, com os nomes da API modular oficial; não é um produto do Google |
| `native-secrets` | segredos guardados pelo cofre do sistema |
| `native-updates` | atualização do app pela rede: o que cada aparelho fez com cada versão, pausar, cancelar e voltar (Windows e Android: `documentation/reference/APP_UPDATES.md`) |
| `native-store` | estado fora da tela, com a API do zustand 5: `createStore`, `persist`, `subscribeWithSelector`, `combine`, `redux` e `shallow` |
| `native-webgpu` | WebGPU sobre Metal, Vulkan e Direct3D 12 |
| `native-win32` | Win32 e COM, e o texto UTF-16 que as chamadas do Windows pedem |

## Pacotes do npm em TypeScript

O ts-native não compila JavaScript (`KNOWN_ISSUES.md` §383). Um pacote do npm de que um programa precisa vem para cá em TypeScript, com o mesmo nome, a mesma
API e a licença do original, e uma fixture que compara com a saída do original no Node.

| Pacote | O que é |
| --- | --- |
| `otpauth` | códigos TOTP e HOTP e o endereço `otpauth://` (9.6.0) |

## `ts-native-*`: a linguagem e as ferramentas

| Pacote | O que é |
| --- | --- |
| `ts-native-compiler` | o compilador; cada `native:*` é uma pasta em `src/features/` |
| `ts-native-asm` | instruções arm64 e x86_64, registradores e passes sobre o assembly |
| `ts-native-types` | os tipos dos módulos `native:*` |
| `@meedwire/ts-native` | o comando `ts-native` |
| `ts-native-module-kit` | empacota um módulo ts-native para Apple, Android e Windows |

A linguagem não conhece a UI (`AGENTS.md` §2.1) e as bibliotecas também não.

## Quem depende de quem

```
@meedwire/ts-native ──► ts-native-ui-app ──► os quatro hosts ──► ts-native-ui-gpu ──► ts-native-ui-engine ──► ts-native-ui
      │                  │                                      │                      └──► ts-native-ui-css
      └──► ts-native-module-kit ──► ts-native-compiler          └──► native-webgpu ──► native-win32
                                        └──► ts-native-asm, ts-native-types
```

Um pacote importa outro pelo nome, declarado no `package.json`; nunca por caminho relativo, e sem ciclo. `bun run check:architecture` cobra isso, e
`bun run check:install` prova: empacota tudo e cria um app fora do repositório.
