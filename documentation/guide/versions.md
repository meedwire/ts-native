# Versões

O que mudou em cada versão, da mais nova para a mais antiga. O código de cada uma é a tag de mesmo número no repositório (`v0.0.15-beta`), e os pacotes do npm são feitos dela.

É uma beta: **qualquer versão pode mudar a API.** O projeto criado pelo `init` fica na versão em que nasceu. Para criar um com uma versão certa, diga o número:

```bash
bunx @meedwire/ts-native@0.0.15-beta init meu-app --template app
```

## 0.0.15-beta · 2027-01-01

- **Corrigido:** um método de `Date`, `Map`, `Set`, lista, texto, número ou `Promise` funciona também quando o tipo diz só parte do valor, como em `(data: { getDate(): number }) => data.getDate()` com um
  `Date`, ou numa união. Antes a chamada lançava, e `data.getTime?.()`, `typeof data.getTime`, `"getTime" in data` e `for...of` sobre `keys()` respondiam errado sem avisar.

## 0.0.14-beta · 2027-01-01

- **Guia de [rotas](routes.md):** páginas, `Stack`, `Tabs`, `Drawer`, modal, janela, guardas e endereços. O README do roteador ainda negava quase tudo isso.
- **Corrigido nas rotas:** com `orders/[id]/[tab].tsx` e `orders/[id]/edit.tsx`, `/orders/7/edit` abre `edit.tsx`; antes abria `[tab].tsx`.
- **Corrigido nas rotas:** `push("./x")` e `push("../x")` chegam à página, como na web.
- **Corrigido:** `performance.mark` e `measure` guardavam só duas entradas; agora guardam todas, e `clearMarks`, `clearMeasures` e `getEntriesByName` respeitam o nome. Medir a partir de uma marca que
  não existe lança, como no Node.
- **Corrigido:** `JSON.stringify` tirava do objeto o campo com `NaN` ou infinito; agora escreve `null`, como no JavaScript.
- **Corrigido:** `strings.length` num tagged template vinha errado, e `strings.raw` agora é uma lista de verdade.
- **Documentação conferida contra o código:** o que os textos ainda negavam, ou ainda prometiam, foi corrigido.

## 0.0.13-beta · 2027-01-01

- **Corrigido na UI:** um elemento com `leaveClassName` que só trocava de classe ficava também desenhado no lugar antigo, até a animação de saída acabar. Era o menu que aparecia fora do lugar por um instante ao
  abrir, quando o app escolhe o lado dele por `onLayout`.

## 0.0.12-beta · 2027-01-01

- **`captureWindow()` rápida:** de 1,2 a 1,7 s para 0,16 a 0,29 s, numa janela de 2880×1740 (M1). A placa de vídeo reduz a imagem, e os programas dela se preparam com a tela parada. Medido no macOS; o código
  é o mesmo nos outros sistemas, mas esta versão ainda não foi conferida no Windows, no Android e no iOS.
- **`encodeJpeg` umas 3 vezes mais rápido,** com os mesmos bytes na saída, e o pacote `native-image` com 80 KB a menos no programa. Ele usa `native:mem`: no Bun só roda com o preload dos testes do repositório.
- **Corrigido no compilador:** um cálculo em `background` ou `parallel` podia rodar na versão lenta do código, bastando o programa ter uma variável de módulo que a tarefa não lê. Agora é tão rápido quanto na
  thread principal.

## 0.0.11-beta · 2027-01-01

- **Imagem da janela:** `captureWindow()`, de `ts-native-ui/capture`, dá a página como está na tela em JPEG, para um relato de problema, sem pedir
  permissão. Conferido no macOS, no Windows e no emulador Android; no iOS o código é o mesmo, mas ainda não foi conferido. Ver [Imagem da janela](native.md#imagem-da-janela).
- **Corrigido no repositório clonado:** os testes de cena no Bun não achavam os pacotes da UI.

## 0.0.10-beta · 2027-01-01

- **Rolagem sem engasgo.** Uma tela com muito texto ou uma tabela criava de 100 a 460 KB de lixo por quadro, e a limpeza da memória entrava no meio da rolagem. Agora são uns 13 KB. `filter` e `backdrop-filter`
  que não mudaram não são refeitos ao rolar: numa lista com desfoque em cada cartão, a placa de vídeo foi de 10,8 para 4,5 ms por quadro (M1).
- **Imagens mais rápidas e com menos memória.** As que estão na tela são pedidas antes, cada servidor tem a fila dele, e uma foto é aberta no tamanho em que aparece: duas de 24 megapixels do app foram de 470 para 175 ms e de
  600 para 155 MB (M1).
- **Programa menor:** uma constante numérica importada de outro arquivo entra como número no código. O app de exemplo perdeu 99 KB.
- **`localStorage` e `sessionStorage`**, com a API do navegador e sem import: `native-app` os dá ao app. O `localStorage` fica num arquivo próprio na pasta do app, e cada `setItem` já está gravado quando
  volta. O projeto do `init` já vem com eles; num app de antes, ponha `native-app` nas dependências. Ver [Guardar dados](native.md#guardar-dados).
- **`persist` sem `storage`** guarda no `localStorage`, como no zustand. Antes não guardava nada.
- **`event.target.value` nos campos,** como na web: em `onInput`, `onChange` e `onSubmit` de `<input>`, `<textarea>`, `<select>`, data e hora. O valor é sempre texto, sem `?? ""`. `event.value` continua, e
  `event.target.checked` segue nas caixas de marcar.
- **Corrigido na UI:** `text-transform` que chega ou sai com `:active` ou `:hover` refaz o texto e a largura dele.
- **Corrigido:** `"types": ["app", "@meedwire/native-background/globals"]` no `tsconfig.json` de um app não achava o pacote.
- **Tamanhos iguais aos do Chrome** em casos que saíam diferentes sem aviso:
  - `<button>`, `<select>`, `<input type="date">` e `type="time"` com `display: block`, `flex` ou `grid` têm a largura do conteúdo;
  - campos e `<textarea>` esticam em `position: absolute` com os dois lados presos, e o `<textarea>` também em grade e com `flex: 1`;
  - `<svg viewBox>` sem largura nem altura ocupa a largura e mantém a proporção;
  - `<img>` com `flex: 1`, ou esticada na altura por uma linha, tira a outra medida da proporção;
  - `aspect-ratio` vale com `max-height`, em `inline-flex` e em `absolute`, e a caixa cresce com o conteúdo;
  - `padding` em % conta na largura de quem se ajusta ao conteúdo, e `height` em % vale em `inline-block` e `inline-flex`;
  - `justify-self` e `align-self` valem em `absolute`; `<table>` ali e `<fieldset>` têm a largura do conteúdo.

### Quebra

- **Número em `lineHeight` é quantas vezes a fonte**, como no React: `lineHeight: 1.5` é uma vez e meia. Antes eram pixels. Quem escrevia `lineHeight: 20` passa a escrever `lineHeight: "20px"`.
  No `StyleSheet` do React Native o número continua em pixels.
- **Muda a aparência** de quem contava com o botão, o `<select>` ou o campo de data em bloco ocupando a linha: diga `width: "100%"`.
- Um store com `persist` e sem `storage` passa a guardar o estado entre uma abertura e outra. Para continuar só na memória, tire o `persist` ou escreva `storage: undefined`.
- O binário de quem usa `persist` com um armazenamento próprio cresce 200 KB num app de tela (514 KB num programa de terminal).

## 0.0.9-beta · 2027-01-01

- **Trabalho com o app fechado**, no Android, iOS, macOS e Windows: o pacote novo `native-background` dá ao app o que o navegador tem, com os mesmos nomes. Um service worker com `sync` (uma vez,
  com novas tentativas) e `periodicSync` (de tempos em tempos), `BroadcastChannel` entre a janela e o serviço, e `navigator.locks`. Para o que fica ligado, que a web não tem, há `BackgroundService`.
  O que muda em cada sistema, e o que ainda não há, está em [Tarefas em segundo plano](background.md). No Android e no iOS foi provado só em emulador e simulador.
- **Um pacote pode dar um global ao app**, pelo `nativeCompiler.globals` do `package.json`, e `new URL("./arquivo.ts", import.meta.url)` põe o arquivo no programa.
- **O terminal mostra o andamento da compilação:** a etapa, a porcentagem e o tempo. A porcentagem vem da última compilação igual, e na primeira só aparecem a etapa e o tempo.
- **`import { Tipo }` não exige mais a palavra `type`.** O arquivo de que só vêm tipos não entra no programa, como no TypeScript.
- **O erro da leitura tipada de JSON diz o campo:** `itens[3].preco`, o que se esperava e o tipo do que veio, também no axios. O valor nunca aparece na mensagem.
- **Rotas:** `useParams()` traz um parâmetro com qualquer nome, da pasta (`[terminalId]`) ou da consulta, já decodificado.
- **Corrigido nas rotas:** mudar a sessão e navegar no mesmo passo, como `signIn()` seguido de `router.replace("/")`, leva à página pedida. Antes a pessoa ficava no login.
- **Corrigido na UI:** `<img src="data:image/png;base64,…">` aparece.
- **Corrigido:** importar um pacote como o `yup` derrubava o compilador. Agora ele diz o que impede o pacote e orienta o fork.

### Quebra

- `valor as Tipo` não compila quando `valor` é `object` ou `{}`, que não garantem nada do tipo. A mensagem diz o que escrever.
- Campo que falta numa leitura tipada de JSON dá `SyntaxError`, e não `Error`; o texto das mensagens mudou.
- O parâmetro de rota chega decodificado: tire o `decodeURIComponent` que o app fazia. Ler um nome que a rota não tem dá `undefined`, e não mais erro ao compilar.
- `setRouteParam` recebe um `Map`, e a função de `registerNavigationCallback` não acrescenta mais parâmetros.
- Um arquivo de que o app só importa tipos não roda mais. Se ele fazia algo ao ser carregado, escreva `import "./arquivo"`.

## 0.0.8-beta · 2026-12-31

- **Na UI:** `<input type="date">` e `<input type="time">`: o valor no formato do idioma, `value`, `min` e `max` como na norma HTML, calendário e lista de horas do próprio
  motor, teclado, e `onInput`/`onChange`. Só paga quem usa.
- **Na UI:** `<legend>` como primeiro filho de um `<fieldset>` fica na borda de cima, que se abre atrás dele, como no navegador.
- **Na UI:** `<wbr>` diz onde uma linha pode quebrar.
- **Na UI:** `ul`, `menu` e `ol` mostram marcador ou número, como no navegador (`list-style`, `start`, `reversed`, `type`, `value`). **Muda a aparência** de quem já usava `<ul>` ou `<ol>`: uma lista que não os quer diz `list-style: none`.
- **Na UI:** `<input list>` mostra as sugestões de um `<datalist>` sob o campo, filtradas pelo que se escreve.
- **Corrigido na UI:** no celular, tocar fora de um campo tira o foco dele e fecha o teclado, também sobre um texto ou uma caixa sem clique.
- **Corrigido no Android:** um link, uma notificação ou outro app que chamava um app já aberto criava uma segunda tela por cima, e o app congelava. Agora a que está aberta recebe o endereço.
- **Corrigido na UI:** um filho que virava `position: absolute` por um `:hover` do pai ficava no lugar em que nasceu.
- **O que ainda não é suportado diz o que usar no lugar.** Um nome ou membro do JavaScript, do navegador ou do Node que não existe aqui (`Temporal`, `localStorage`, `require`, `Atomics`) para a
  compilação com a linha e a alternativa, em português. Antes alguns saíam como `Unresolved identifier`.
- **Linguagem e biblioteca:** `Promise.any`, `Promise.withResolvers`, `Map.groupBy` e grupos com nome em expressões regulares (`m.groups?.ano`). Só paga quem usa.
- **`Intl`:** `Intl.NumberFormat` em português, espanhol e inglês, com moeda, porcentagem e `notation: "compact"` (`R$ 1,2 mi`). O programa leva só os idiomas que cita.
- **Datas no idioma e no fuso:** `Intl.DateTimeFormat` e `data.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })`, com o horário de verão das regras do sistema. Fuso que não existe dá `RangeError`.
- **Plural, tempo relativo e listas no idioma:** `Intl.PluralRules`, `Intl.RelativeTimeFormat` (`há 3 dias`, `ontem`) e `Intl.ListFormat` (`Ana, Bia e Caio`).
- **Ordem e nomes no idioma:** `nomes.sort(new Intl.Collator("pt-BR", { numeric: true }).compare)`, com o ñ do espanhol, e `Intl.DisplayNames` para o nome de países, moedas e línguas.
- **Corrigido:** `new Error("…", { cause: erro })` compilava e perdia a causa. Agora `erro.cause` a devolve.
- **Corrigido:** chamar do próprio programa uma função marcada com `@abi("value")` trocava os argumentos de lugar: vinha o número errado, ou o programa fechava.
- **Binário menor:** só entra do sistema o que o programa usa, também no Windows e no Android. Um programa que calcula um hash foi de 2,4 para 1,3 MB no Windows e de 2,0 para 1,0 MB no Android.
  `import fs from "native:fs"` (e `crypto`, `util`, `* as`) passou a pesar o mesmo que o import por nome. Num app com tela a diferença é de uns 2 %.
- **Um ícone por sistema:** `icon` no `ts-native.json` aceita `{ "default": "icon.png", "windows": "outro.png" }`, com `windows`, `macos`, `android` e `ios`. O texto único continua valendo.
- **Mais HTML:** `abbr`, `bdi`, `data`, `time`, `output`, `q`, `hgroup`, `menu` e `search`, com o estilo de nascença do Chrome; setas do teclado em `<input type="number">`.
- **`<select>` abre a lista,** com `<option>` e `<optgroup>`, por clique e por teclado, com `onChange`.
- **Tabelas:** `table`, `thead`, `tbody`, `tfoot`, `tr`, `th` e `td`, e `display: table` no CSS, com o layout do Chrome: colunas pelo conteúdo ou por `table-layout: fixed`, `border-spacing`, `border-collapse`, `vertical-align`, `colSpan`, `rowSpan`, `caption`, `colgroup` e `col`.
- **Mais CSS:** `text-align: justify` e `text-align-last`, `ex`, `sqrt()`, `sin()` e as outras em `calc()`, `:dir()`, `background-position-x` e `-y`, `overscroll-behavior: contain` e `none`.
- **Ícones de fonte:** `@font-face` lê TTF, WOFF e WOFF2, e `content: "\e900"` mostra o ícone. O CSS do FontAwesome, do Material Icons ou do iconfont entra como está, e vão no programa só os
  ícones que o app cita. O nome também serve: `<i class="material-icons">home</i>`.
- **`<AppBar system title="Pedidos" className="topo" />`:** a barra original da janela fica, pintada com o `background` da classe e com o texto claro ou escuro pelo contraste, no Windows e no Mac.
  No celular pinta só atrás do relógio.
- **`unicode-range`:** uma família em vários arquivos, como no CSS do Google Fonts, funciona como no navegador.
- **CSS que o motor não sabe desenhar para a compilação,** com arquivo, linha e o que usar. Antes era ignorado calado: um app que tinha uma dessas linhas agora precisa tirá-la.
- **Corrigido na UI:** a lista de um `<select>` mais longa que a janela rola, com o dedo, a roda e o teclado.

### Quebra

- `<ul>`, `<menu>` e `<ol>` mostram marcador ou número. Para a lista como era: `list-style: none`.
- Uma linha de CSS que o motor não sabe desenhar para a compilação. Tire a linha, ou use o que a mensagem diz.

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
