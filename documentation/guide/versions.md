# Versões

O que mudou em cada versão, da mais nova para a mais antiga. O código de cada uma é a tag de mesmo número no repositório (`v0.0.7-beta`), e os pacotes do npm são feitos dela.

É uma beta: **qualquer versão pode mudar a API.** O projeto criado pelo `init` fica na versão em que nasceu. Para criar um com uma versão certa, diga o número:

```bash
bunx @meedwire/ts-native@0.0.7-beta init meu-app --template app
```

## 0.0.7-beta · 2026-12-30

- **`html`, `body` e `:root`:** as regras chegam à página: fonte, cor, variáveis, `rem` pelo `font-size` do `html`, `padding`, `display` e `min-height`. O fundo do `body` (ou do `html`) cobre
  a janela toda, mesmo quando a página é menor. Antes essas regras eram ignoradas; `:root` valia só para o primeiro elemento do app.
- **`Tabs` e `Drawer` instalados do npm:** a barra e a gaveta saíam sem estilo, porque o compilador só reconhecia o pacote pelo nome sem o escopo.
- **`<AppBar>`, a barra do app no lugar da barra da janela:** no Windows e no Mac a faixa de cima é sua, pintada pelo CSS, e o vazio dela arrasta a janela; `<WindowControls />` desenha minimizar,
  maximizar e fechar no Windows, e no Mac os três botões do sistema ficam dentro dela. No Android e no iPhone a cor segue até atrás do relógio, e com `side="bottom"` até atrás da linha de
  gestos. `systemBars` esconde e devolve as barras do celular, e `appWindow` minimiza, maximiza e fecha por código. Só paga quem usa. Ver [Como usar](using.md).
- **`native-app/storage`:** `deleteStore` apaga um arquivo de valores e `trim()` refaz o arquivo na hora, para o que foi tirado não deixar resto no disco.
- **Corrigido:** um programa que importava um módulo com tarefas de thread que ele não usava não compilava.

## 0.0.6-beta · 2026-12-29

- **Modal:** `<dialog open modal onClose={…}>`, com `::backdrop`, `closedBy` e a página de trás parada; e o `<Modal>` do `ts-native-ui-react-native`. Esc e o voltar do Android pedem para fechar.
- **Tela em modal:** `presentation: "modal"` ou `"transparentModal"` numa `Stack.Screen` abre a rota por cima da página, com histórico próprio, cabeçalho (`headerShown`) e `animation`
  (`slide_from_bottom`, `slide_from_right`, `fade` ou `none`). Só paga quem usa.
- **`Tabs` e `Drawer`:** `<Tabs>` com `<Tabs.Screen name options={{ title, tabBarIcon, tabBarLabel, tabBarBadge, href: null }}>` e `<Tabs.Protected>`, `tabBarPosition` e `tabBarStyle`;
  `<Drawer>` com `drawerType` (`front` ou `permanent`), `drawerPosition`, `drawerIcon`, `openDrawer()` e `closeDrawer()`. Cada tela fica como foi deixada, com rolagem e histórico, também
  quando outra página abre por cima. Só paga quem usa.
- **Animação de troca:** `animation` em `screenOptions` ou numa `Stack.Screen` (`default`, `slide_from_right`, `slide_from_left`, `slide_from_bottom`, `fade`, `none`), com `contentStyle`. Sem
  ela a troca é imediata, como antes. Segue o "reduzir movimento" do sistema. Só paga quem usa.
- **Endereços conferidos ao compilar:** `bunx ts-native types` escreve `routes.d.ts` com os endereços das páginas; com ele no projeto, `push`, `replace` e `<Link>` com um endereço que não
  existe não compilam. O arquivo se atualiza a cada compilação, e o endereço que só se conhece rodando vai por `openPath`. Sem o arquivo nada muda.
- **`headerLeft` e `headerRight`** nas opções de uma tela.
- **Outra janela no Windows e no Mac:** `openWindow((window) => <Tela />, { title, width, height, onClose })`, ou `presentation: "window"` numa `Stack.Screen`, que abre a tela com endereço e
  histórico próprios. As janelas são do mesmo programa e veem os mesmos sinais. No celular, `openWindow` cobre a tela e a rota abre como página. Só paga quem usa.
- **Valores por chave, `native-kv`:** `createKv({ id })` de `native-app/storage`, com a API do react-native-mmkv: `set`, `getString`, `getNumber`, `getBuffer`, `getObject<T>` conferido,
  `addOnValueChangedListener`. Mudar uma chave grava só ela: com 700 guardadas, de 11,6 ms para 0,016 ms num Redmi. O que o app fechado à força já tinha gravado fica. O `openStore` de antes
  usa o mesmo arquivo novo e lê o antigo. Não lê o arquivo do MMKV, e não cifra: segredo vai em `native-secrets`.
- **Firebase, `native-firebase`:** login, Firestore e Realtime Database com os nomes da API modular oficial, em TypeScript, sem o SDK do Google: `signInWithEmailAndPassword`,
  `signInWithCustomToken`, `onSnapshot`, `onValue`, `runTransaction`, `onDisconnect`. Sem cache em disco: a tela muda quando o servidor confirma. O Realtime Database deu as
  mesmas 137 linhas do SDK oficial contra os emuladores, no macOS, num Android e num Linux. **Ainda não foi testado contra o servidor real do Google**, nem no iOS, no Windows ou
  dentro de um app do Android. Não é um produto do Google. Ver [Firebase](firebase.md).
- **Mais leve:** classe, função e constante que o programa não usa não vão mais para o binário, em nenhum sistema; nem o que ele não alcança das APIs do Mac, do iPhone e do Android.
- **Windows:** com a janela minimizada, os timers do app continuam andando.
- **Corrigido:** com `:first-child`, `:last-child` e outras regras de posição no CSS, um componente dentro de outro rodava antes da hora: rodava mais de uma vez, perdia o que tinha
  guardado e, nas abas, mostrava a tela errada. Agora só roda antes quem é contado (`:last-child`, `:only-child`, `:nth-last-child`), uma vez, e no lugar certo.
- **Corrigido:** um método seu chamado `addressOf` ou `symbolAddress` era tomado pelo do `native:ffi`, e um nome repetido no topo de dois arquivos parava a compilação.
- **Corrigido:** `height: fit-content` com `top` e `bottom` esticava o elemento.
- **Corrigido:** com o mouse, clicar num botão e logo depois num campo contava como clique duplo e selecionava a palavra.

## 0.0.5-beta · 2026-12-29

**Novo**

- **`{...props}` em JSX**, em componente e em elemento: `<Card {...props} />`, `<div {...props} className="x" />`. Antes a compilação parava. Só paga quem usa.
- **Navegação com a API do Expo Router:** `<Stack.Screen name="…" options={{ title, headerShown }} />`, `<Stack.Protected guard={…}>`, `screenOptions`, e `navigate`, `dismissTo` e
  `dismissAll`. Uma tela fechada pela guarda não abre nem pelo endereço. Ainda não há `Tabs`, `Drawer`, tela modal, animação de troca, nem endereço conferido ao compilar.
- **`StyleSheet`** em `ts-native-ui-react-native`: `create`, `flatten`, `compose`, `absoluteFill` e `hairlineWidth`; e `style` aceita lista, com `false` e `undefined` no meio.

**Mais leve e mais rápido**

- Achar a página de um endereço não refaz a conta de cada rota: trocar de página num app de 42 rotas custa 7 µs num M1, com ou sem guarda.
- Uma propriedade posta numa função (`Stack.Screen = …`) que ninguém lê não vai para o binário.

**Corrigido**

- `native-axios`: o `tsc` de um app acusava falta de `override` em `cause`.

## 0.0.4-beta · 2026-12-29

**Novo**

- **Atualização do app pela rede** (OTA), no Windows e no Android: só a diferença viaja, a versão que quebra volta sozinha para a anterior, e quem publica vê o que aconteceu em cada
  aparelho, pausa ou cancela. Ver [Atualizar o app pela rede](updates.md).
- **Bibliotecas com a API das que você já usa**, escritas em TypeScript e pagas só por quem importa: `ts-native-ui-react` (os hooks do React) e `ts-native-ui-react-native`
  ([guia](react.md)), `native-axios` ([axios](axios.md)), `native-store` e `ts-native-ui-store` ([zustand](state.md)), `native-query` e `ts-native-ui-query` ([TanStack Query](query.md)).
- **`native:fs` no Windows e no Android**, com `copyFile`, `cp`, `access`, `exists`, `mkdtemp`, `opendir`, links, `readv` e `writev`.
- **Erros e travadas:** `onError` recebe o que o app lançou e ninguém tratou, sem fechar o app; `onStall` e `takeWork` medem o trabalho da tela. Ver [Como usar](using.md#saber-do-que-falhou-e-do-que-travou).
- **Linguagem e biblioteca:** `Object.groupBy`, `structuredClone`, `Object.freeze` que congela de verdade, `String.raw`, `codePointAt`, `toLocaleString` em português e inglês (com moeda e
  porcentagem), `Blob`, `File`, `atob`, `btoa`, `util.parseArgs`, `util.styleText`, `util.isDeepStrictEqual`.
- **`JsonReader<T>`:** uma função sua que lê JSON para quem a chama recebe a forma do `T` e confere o que chegou.

**Mais leve e mais rápido** (o mesmo programa, na 0.0.3 e agora)

| | 0.0.3 | 0.0.4 |
| --- | --- | --- |
| Programa com só `console.log` | 81 KB | 68 KB |
| Programa com `fetch` | 923 KB | 796 KB |
| Programa com `native:fs` | 1,7 MB | 1,4 MB |
| Servidor HTTP | 3,2 MB | 2,7 MB |
| App de loja no Android | 41,9 MB | 36,5 MB |
| Instruções de um programa com classes | 100% | 85% |
| Instruções de um programa com JSON e RegExp | 100% | 76% |
| Lista rolando num Android de entrada: quadros atrasados | 7,6% | 1,0% |

**Corrigido**

- `console.log(n, f(), n)` mostrava nos dois lugares o `n` de depois de `f`.
- `{ ...dicionário, campo }` põe as chaves na ordem em que foram escritas.
- Uma lista ausente lida com `!` (`tabela[9]!.length`) lança `TypeError`; antes encerrava o programa.
- Um getter de classe que entra num tipo que o declara como campo é recusado ao compilar; antes dava `undefined`, calado.
- `persist` compara o que estava guardado com o tipo do estado antes de usar, e fica com o estado inicial se um campo mudou de tipo.
- A foto que sai da tela devolve a memória da placa de vídeo, e volta quando reaparece.
- Em alguns aparelhos com Android 16, o app fechava ao mostrar o primeiro emoji ou letra que só a fonte do sistema tem.

### Quebra

- `BigInt` é recusado com uma mensagem que diz o que usar no lugar.
- `JSON.parse<T>` com `T` ainda aberto, dentro de função genérica, é recusado: receba um `JsonReader<T>`. O mesmo com `persist`.
- Um valor com um getter, entregue a um tipo que o declara como campo, não compila mais: declare `get` no tipo.

## 0.0.3-beta · 2026-12-28

- **iOS:** os apps abrem no simulador, desenhados por Metal (`ts-native run --platform=ios`). Ainda não foi testado num aparelho.
- **Linux:** programas sem tela, com sinais, `fetch`, `WebSocket` e `EventSource`.
- **Windows:** rede (`native:net`, `http`, `https`, `tls`, `http2`, `dns`), também em app com janela.
- **Fotos da internet** na tela, nos quatro sistemas, lidas fora da thread da interface. `native-image` lê, corta e grava PNG e JPEG.
- **Tela:** eventos de ponteiro, `<textarea>`, barra de rolagem que se arrasta, escolha de arquivo do sistema.
- **App:** primeiro e segundo plano, links próprios, pasta de dados e armazenamento.
- **Rede:** TLS 1.2 no cliente e no servidor, certificado de cliente, `protocols` e `headers` no WebSocket. Um pedido HTTP custa 206 mil instruções, e não 455 mil.
- **Linguagem:** `normalize`, `localeCompare` e maiúsculas do Unicode inteiro, `\p{…}` e índices no RegExp, mais funções de `Math`, `scrypt`.
- **Velocidade:** texto somado em laço, RegExp global, `replaceAll`, `join`, URL e `Object.keys` não ficam mais lentos ao quadrado com o tamanho.
- **Edição ao vivo** no Mac troca o código direto na memória.

## 0.0.2-beta · 2026-12-26

- **Linguagem:** campos `#privados`, `static { }`, `get` e `set` em literal, `await` no topo do módulo, iterador próprio, funções geradoras e assíncronas, `for await`, `using`, `fn.name`.
- **Texto nítido em qualquer tamanho:** o app leva o contorno das letras, e não imagens delas. O pacote perdeu 1,1 MB.

## 0.0.1-beta · 2026-12-26

A primeira: o compilador, a biblioteca do Node, e a UI em TSX e CSS no macOS, no Android e no Windows.
