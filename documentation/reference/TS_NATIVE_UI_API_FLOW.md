# TS Native UI: do TSX ao pixel, e do toque de volta ao TSX

Documento de partida da interface. Diz qual é a cadeia de execução, o que cada etapa lê e escreve, quem chama quem e quanto deve custar.
Arquivo por arquivo: [mapa dos módulos](TS_NATIVE_UI_MODULE_MAP.md). Partes com documento próprio: [rolagem e listas](TS_NATIVE_UI_SCROLL_FLOW.md),
[texto e fontes](TS_NATIVE_UI_TEXT_FLOW.md), [imagens e SVG](TS_NATIVE_UI_IMAGE_FLOW.md), [campos e foco](TS_NATIVE_UI_INPUT_FLOW.md),
[GPU](WEBGPU_BACKEND.md), [testes](SCENE_TEST_API.md).

## 1. A ideia

**A tela mora em tabelas de números fora do heap, e o custo de uma mudança é o do que mudou.** Não há objeto por elemento desenhado, não há
árvore refeita a cada estado, não há lista de comandos guardada para remendar.

| Pergunta | Resposta |
| --- | --- |
| Onde está a tela? | Na tabela de nós: 64 bytes por caixa, em ordem de documento |
| Onde está a aparência? | Na tabela de estilos: 264 bytes por estilo distinto, dividido por todos os elementos iguais |
| O que o coletor vê? | O que o app criou (JSX, sinais) e os lugares vivos da seção 4. Não as caixas, textos, linhas ou quads |
| O que fica do quadro anterior? | Nada do desenho. Cada quadro é pintado inteiro a partir das tabelas, só na parte visível |
| O que é incremental, então? | A composição (só o componente que leu o sinal) e o layout (só até onde a diferença chega) |

Pintar tudo de novo é barato porque a pintura só lê números e pula o que está fora da vista; por isso não existe invalidação de pintura, e a
classe de defeito "ficou um pedaço da tela antiga" não existe.

## 2. A cadeia inteira

```text
COMPILAÇÃO (Bun, uma vez)
 app.tsx ──► compilador ──► pede módulos ao provider ──► program.ts escreve o programa: páginas, CSS, fontes, ícones, funções do host
                       └─► IR ─► assembly ─► biblioteca (Android .so, macOS .dylib) ou programa (Windows, iOS)

ABERTURA
 host ──► QuadWindow.attach/resize ──► 1º frame ──► new Screen ──► new Tree.mount
                                                                    ├─ compose.ts   JSX ─► nós
                                                                    ├─ styles.ts    regras ─► estilos
                                                                    └─ layout.ts    tamanhos e posições

CADA QUADRO QUE O HOST PEDE
 QuadWindow.frame(agora)
   └─ Screen.frame     relógio do gesto, rolagem, piscar do cursor
        ├─ Tree.update    sinais que mudaram ─► só os nós deles ─► só o layout alcançado
        └─ Tree.tick      animações e transições deste instante
   └─ Screen.paint ─► paint.ts     tabelas ─► quads (40 bytes cada)
   └─ QuadRenderer.encode          quads ─► WebGPU ─► Metal | Vulkan | Direct3D 12
   └─ devolve em quantos ms quer o próximo quadro (0 = já, -1 = só quando algo acontecer)

ENTRADA
 host ──► Screen.pointer/wheel/key/insert ──► nodeAt (quem está no ponto) ──► handler do app ──► sinal.set ──► próximo quadro
```

Escondida (painel fechado, janela coberta ou minimizada), a página não desenha: o host chama só o tique (`ntui_host_tick` no macOS,
`nativeTick` no Android, com o app atrás de outro). O app sabe por `isAppVisible()` e
pode parar o que só serve para ser visto. O primeiro quadro da volta vai para a tela junto com a janela, para o desenho antigo não aparecer.

Tudo o que está em "cada quadro" roda numa thread só, a da interface. Outras threads só esperam (relógio dos timers) ou decodificam imagem,
e não criam valor de TypeScript.

Socket (`native:net` e o que se apoia nele: `native:http`, `native:tls`…) e `fetch` chegam pelo caminho dos timers: uma thread do runtime dorme no
sistema até haver o que ler, sinaliza um timer, e a que espera por timers pede um quadro (ou só o tique, com a página escondida). O callback roda na
thread da interface, no começo desse quadro. O host não tem código para isso, e um app sem socket não tem a thread nem o resto. Ver
[KNOWN_ISSUES.md](KNOWN_ISSUES.md) §541.

## 3. Compilação

1. `cli.ts compile <entrada>` descobre o provider pelo `package.json` do `ts-native-ui-app` (`nativeCompiler.virtualModuleProvider`). O
   compilador não conhece o nome do framework; o contrato está em [ARCHITECTURE.md](ARCHITECTURE.md).
2. `program.ts` (`ts-native-ui-app`) escreve UM módulo: importa as páginas de `app/` (ou o componente exportado), junta os CSS importados
   para no CSS que o motor ignoraria (`check-css.ts`, com arquivo e linha; §695 de KNOWN_ISSUES) e os LÊ ali mesmo (`write-sheet.ts`: o app leva tabelas, e não o texto; `ready-sheet.ts` as relê), assa as fontes de `@font-face`, embute os SVG citados e gera as funções que o host chama (`nativeRenderFrame` no Android,
   `ntui_host_*` no macOS, `runWindow` no Windows e no iOS).
3. O JSX vira chamada de `jsx`/`jsxs`/`Fragment` de `ts-native-ui/jsx-runtime`, que o arquivo tem de importar. Uma expressão que lê estado e
   está no texto ou em `value` é embrulhada em `reactive(() => ...)`: por isso um sinal lido ali atualiza só aquele texto.
4. Atributo que não foi escrito chega como `undefined`. Não há valor padrão inventado pelo compilador.

O que ficou depois de um `await` roda no fim de cada evento (`__ntui_jobs`, que o compilador preenche se o app tem promessas) e no começo e no
fim de cada quadro. No Windows, depois de cada mensagem da janela. Ali mesmo se confere quem falhou: uma promise rejeitada que ninguém tratou vai para
`__ntui_rejected`, que escreve no log `uncaught (in promise) Nome: mensagem, at src/api.ts:12` (`logRejection`, em `screen.ts`), e o app segue.

O valor passado pelo host é sempre inteiro: medida em milésimos de px, tempo em ms e µs desde o início.

## 4. As tabelas

Todas saem de `reserveRegion` (`memory*.ts`): faixa grande de endereços reservada uma vez, cuja página só ocupa memória quando é escrita.
Nenhuma tabela é copiada para crescer. Medida interna: 1 px = 64 unidades (`PX`), a do Chrome, com o
resto cortado (`whole`); só o tamanho da fonte e o `letter-spacing` são mais finos (`FINE`, 1024). Sobra de `flex`, `fr`, `justify-content`, linhas e
margens automáticas é repartida em unidades inteiras, sem perder nenhuma: por isso o que cabe exato no Chrome cabe aqui (régua `unit-*`).

| Tabela | Arquivo | Registro | Quem escreve | Quem lê |
| --- | --- | --- | --- | --- |
| Nós | `tables.ts` | 64 B por caixa: estilo, texto, tamanho da subárvore, distância ao pai, posição, medidas | `compose`, `tree`, `layout` | `layout`, `paint`, `scroll`, `screen` |
| Estilos | `tables.ts`, escrita em `styles.ts` | 264 B por estilo distinto | `styles`, `transitions`, `keyframes` | `layout`, `paint` |
| Textos e pedaços | `text.ts` | 32 B por texto, 16 B por pedaço entre quebras possíveis | `text` | `layout`, `paint` |
| Fragmentos | `fragments.ts` | uma linha de um texto ou parte de uma caixa em linha | `layout` | `paint`, `scroll` |
| Glifos | `ink.ts` | 32 B por letra, tamanho e parte de px: o quad dela e onde está na folha | `ink` | `paint` |
| Quads | `paint.ts` | 40 B por retângulo, glifo, sombra, imagem | `paint`, todo quadro | GPU |

Os nós ficam em ordem de documento e uma subárvore é uma faixa contígua. O pai é guardado como distância, então mover uma faixa não obriga a
consertar nada dentro dela.

**Lugar** (`Place`, em `tree.ts`) é o único objeto do heap ligado à tela, e só existe para o que pode mudar ou precisa ser achado de novo: a
página, um componente que leu sinal ou criou algo, um sinal no texto, uma lista e os elementos com handler, estado, rolagem ou animação. Um
elemento comum não tem lugar.

## 5. Abrir uma página

`Tree.mount` → `Composer.page`:

1. **Compor** (`compose.ts`). Percorre o JSX uma vez. Cada elemento escreve um nó; um componente roda quando a página chega nele (sempre
   preguiçoso), e `watchSignals` anota nos sinais que ele leu o número do lugar dele. O nó da página é o `<body>` (`pageKind`): o `<html>` só passa a ele o que se
   herda e o `rem`, e a cor de fundo de um dos dois vira a da janela (`StyleBook.canvas`), em vez de ser pintada na caixa.
2. **Estilizar** (`styles.ts`, `cascade.ts`). `StyleBook` procura o *tipo* do elemento (`StyleKind`: tag, id que a folha usa, classe, estado,
   dentro do tipo do pai). Se já existe, o nó recebe o número do estilo e pronto; seletor só é comparado uma vez por tipo, não por elemento.
   Regra de posição (`:first-child`, `:nth-child`, `:nth-of-type`, `+`, `~`, `:empty`) tira a página do caminho simples (`composer.plain`): aí cada elemento
   que pode casar guarda também com quais regras de posição casou. As declarações de uma regra só são lidas quando ela casa pela primeira
   vez (`entriesFor`), e uma com `var()` é resolvida uma vez por ambiente de propriedades: o custo segue o que a tela usa, não a folha. `inherit` do que não se herda relê as
   regras do pai uma vez por estilo que o diz (`take`); quem não o usa não paga nada.
   `::before` e `::after` são nós (`compose.ts`, `make`), sem objeto: só nos elementos que uma regra com `content` pode pegar pela tag, id, classe ou atributo
   (`CascadeSheet.makes`). Um estado muda o estilo e o texto deles, nunca a estrutura. O toque num deles é do elemento.
3. **Medir texto** (`text.ts`). Uma vez por conteúdo e fonte, em unidades da fonte. Mudar largura, tamanho ou alinhamento não relê caracteres.
4. **Layout** (`layout.ts`, `out-of-flow.ts`). Blocos, linhas e flex em uma passada; depois os absolutos e fixos. `F_PLAIN_LINE` e
   `F_PLAIN_ITEM` marcam a linha flex comum e a levam pelo caminho curto (`plainFlex`).
   Tabela (`F_TABLE`) é de `table-layout.ts`, que só entra no app que mostra uma: `useTables` o liga ao layout (`setTables`) e ao estilo (`setParts`). Do mesmo jeito entram a lista do `<select>` e do `<datalist>` (`useSelects`) os números das listas (`useLists`) e as letras que um estado muda com `text-transform` (`useLetterCases`): o programa do app os chama conforme o que as páginas citam.
   Com `border-collapse: collapse`, `table-borders.ts` diz antes das larguras quem vence em cada aresta; a célula veste metade delas enquanto é medida e a tabela as pinta por cima das células.

## 6. Mudar um estado

```text
sinal.set ─► fila ─► calculados e efeitos (fim da transação) ─► número dos lugares que leram fica em takeChangedWatchers
próximo quadro: Tree.update
  ├─ texto no lugar de texto   writeText: mede e marca o nó. Nada é composto
  ├─ componente                roda de novo ─► replace: compõe só o conteúdo dele no lugar da faixa antiga
  │                             e um componente filho com os mesmos atributos é copiado como está (keep), com estado, rolagem e foco
  │                             se só mudou o que há em volta (uma classe acima), ele também é copiado e recebe os estilos novos (settleKinds)
  └─ lista                     ver o documento de rolagem
layoutTouched ─► layoutChange (update.ts)
  refaz a caixa que mudou, na mesma largura. Se nada do que o pai leu dela mudou (altura, linha de base, margens, mínimos), para ali.
  Senão sobe um nível. Mais de 4 mudanças no mesmo quadro: uma passada só pela página, que pula o que não está marcado
```

**O custo de um componente que muda não depende da página**: `update` vai direto aos lugares que os sinais avisaram (até `FEW`;
com mais, ou com outra marca, olha todos uma vez), `replace` põe os lugares novos onde estavam os antigos quando são tantos quantos eram, e as listas de quem
rola, anima ou ouve o tamanho só são refeitas quando algo delas entrou, saiu ou andou (`isListed`). O layout também para no componente: quando ele era e continua sendo
uma caixa só, no fluxo e com o mesmo estilo, a caixa nova herda as medidas da antiga (`keepMeasures`, `takeMeasures`) e segue por `layoutChange`, como um texto que mudou; o
pai só é refeito se leria dela outra coisa (KNOWN_ISSUES §599).

**Quem guarda algo com cada componente** (`box-tree/instances.ts`, que só `ts-native-ui-react` importa): `makeTreesWith` troca a `Tree` e o `Composer` por derivados que
dizem qual componente continua. O corpo roda em `ComponentHost.run`; `tellLaidOut` vem depois do layout e antes do desenho, no mesmo quadro; `tellShown`, no começo do
quadro seguinte. O estado sabe o número do seu lugar (`ComponentState.watcher`) e avisa a mudança com `tellWatcher`, sem sinal. Ver `REACT_LIBRARIES.md`.

**Achar o componente que já estava lá** (`Tree.find`): o que sai é indexado uma vez por três correntes (o próprio nó; igual no mesmo tipo de pai;
igual em outro), e cada valor de prop ganha um número pela identidade. Um valor que nada do que sai tem encerra a busca na hora, e quem não
serve mais sai da corrente. Trocar uma lista inteira custa o tamanho dela (KNOWN_ISSUES §556).

A fila e a tabela de números (`byId`, `tree.ts`) são uma só para o programa. O número de um lugar que saiu só volta ao uso depois que a fila foi lida: até lá, um
aviso nela pode ser sobre o lugar que saiu (KNOWN_ISSUES §395).

Regras que valem para quem escreve o app:
- O corpo de um componente roda de novo quando muda um sinal que ele leu no corpo. Atributo (menos `value`) é lido no corpo.
- Sinal criado dentro do corpo nasce de novo quando o corpo roda. Estado que precisa durar fica no módulo ou no pai.
- Mudar um objeto no lugar (`pedido.status = "x"`) não avisa ninguém. Troque o valor do sinal.

## 7. Estados, transições e animações

- `:hover`, `:active`, `:focus`, `:checked`: `Screen.light`/`setFocus` → `Tree.setState` → `restyle.ts`, que dá ao elemento e ao que está dentro
  o estilo do outro tipo. Se os dois estilos têm o mesmo layout, nada é medido de novo. Só elemento cujo tipo reage ao estado é visitado.
- `transition`: `transitions.ts` guarda os registros de partida e de chegada e escreve, a cada instante, um registro próprio do elemento.
  `transform` anda por números lidos uma vez de cada ponta (`transformWay`), sem texto por quadro. Vários elementos mudando de tamanho no
  mesmo quadro são medidos juntos, também quando o destino é uma parte (%) da caixa de fora.
- Quando um componente roda de novo, `carry` procura o elemento que continua cada um dos antigos: o de mesmo `id`; senão, dentro do que o pai
  dele virou, o da mesma classe na mesma ordem, ou a mesma posição se só a classe mudou. É ele que segue a transição, a animação, a rolagem e o
  foco. Com outra `key` é outro elemento: a animação começa do zero.
- `@keyframes`: `keyframes.ts` troca os valores da cascata pelos do instante. `motion-timing.ts` e `motion-values.ts` são as contas puras.
  Sem `0%` ou `100%`, a ponta é o que o elemento tem sem a animação. Só um nome por elemento em `animation`.
  Quem só muda `opacity` e `transform` não recompõe o estilo a cada quadro: `repaint` escreve os dois números no registro do elemento. Vale também
  para o estilo de imagem; `!important` só tira desse caminho se for sobre um dos dois. No `animation-delay` o estilo é calculado uma vez.
- Animação de `opacity` ou `transform` faz do elemento um contexto de empilhamento enquanto corre ou espera, e depois só com `forwards` ou `both`,
  como no Chrome: um fundo `absolute` dentro dele cobre o que não tem `position`.
- `display: none` não anima; ao aparecer, a animação começa do zero.
- O elemento refeito no meio ou depois da animação vai ao instante que a pessoa vê junto com o layout (`Tree.catchUp`), sem esperar o próximo quadro: um clique pode chegar antes dele.
- `style` no elemento aceita função com parênteses fechados (`transform`, `cubic-bezier()`, `calc()`); `url(` e comentário são recusados.
- `leaveClassName` (`leaving.ts`): o elemento `absolute` ou `fixed` que saiu da árvore, sem outro igual no lugar, ganha essa classe e fica na tela até a animação ou transição acabar. O lugar dele não tem elemento: não recebe toque, não é achado por `id` e os sinais já pararam. Se nada se move, ou se ele não aparece (`display: none`), sai na hora. Elemento no fluxo sai na hora, porque seguraria o lugar dos vizinhos. Trocar de classe não é sair: quem continua no mesmo lugar, com o mesmo `leaveClassName`, só muda de classe (`Tree.goesOn`).
- A animação que um estado ou uma classe liga começa no próximo quadro, não no último que houve.
- `onTransition*` e `onAnimation*` são avisados depois do quadro que mostra o valor.

### Medida para o app (`onLayout`)

O CSS resolve quase tudo sem o app saber tamanho nenhum. Quando ele precisa (o fim de uma lista que sobe a altura da barra que a cobre), o elemento declara
`onLayout`: `{ type, x, y, width, height, target, currentTarget }`, em px, com `x` e `y` a partir do pai e sem rolagem, `sticky` nem `transform`.
- Avisado ao aparecer e quando um dos quatro números muda, **depois do layout e antes de desenhar**: o que o app muda ali entra no mesmo quadro (`Screen.tellSizes`).
- `display: none` é tudo zero. O elemento que a composição troca por outro igual não é avisado de novo com a mesma medida.
- Duas caixas que se empurram param depois de quatro voltas por quadro e seguem no próximo; o app não trava.
- Custo: só quem o declara ganha lugar e entra em `Tree.sized`; quadro sem layout novo não olha nada.

## 8. Pintar

`paintPage` anda pelos nós em ordem de pintura do CSS (grupo, z negativo, blocos, texto, posicionados por z) e escreve quads. Fora da vista,
pula a subárvore inteira quando `staysInside` garante que nada dela escapa. Um pai com `overflow: hidden` só dispensa o recorte quando
`cutsNothing` confirma que os filhos cabem **e** que nenhum pinta fora da própria caixa (sombra, contorno, sombra de texto: `B_INK`). Junto dos quads saem tabelas curtas: recortes (`SPACE`), matrizes,
gradientes, grupos translúcidos (`GROUP`) e imagens (`CUT`).

`QuadRenderer` envia essas tabelas como estão e faz um desenho por sequência de quads do mesmo programa. `quad-shader.ts` tem um programa que
desenha tudo e outros mais baratos para o que cobre a maior parte da tela (retângulo, glifo, caixa comum, grupo, sombra).

**`transform` que só desloca** (`onlySlides`) não usa matriz: a caixa é pintada onde vai parar, como o que rola, e segue nos programas baratos.
No caminho anda de ponto em ponto do aparelho; parada entre dois pontos, fica com a matriz, como no Chrome. Escala e giro usam a matriz, que
leva tudo ao programa que desenha tudo: em tela cheia isso custa mais de um quadro num celular barato. O grupo translúcido tem o tamanho do que
está nele, já depois da matriz (`reachOf`).

**Recorte de cantos redondos** custa um teste por pixel, então só vale para o que está perto de um canto: descendo a árvore, a primeira caixa
longe de todos eles, com tudo o que tem dentro (`staysInside`), segue com o mesmo recorte sem os cantos (`awayFromCorners`). Sombra, contorno e
o que é deslocado por `transform` voltam ao recorte redondo (`roundOf`).

**`filter` e `backdrop-filter`** (`filters.ts`). O estilo guarda passos em números: funções de cor seguidas viram uma matriz, `blur` e `drop-shadow` são um passo cada. Uma cor
só passa pela matriz no processador, e o quad sai já filtrado; uma imagem sozinha leva a matriz para o programa dela. O resto vira uma região
(`PATCH`): o retângulo do aparelho que a caixa cobre depois dos recortes, com a folga do desfoque no caso de `filter`. `quad-filters.ts` pinta
numa textura os quads do grupo, ou os que estão atrás da caixa, passa pelos passos e entrega a um quad só (`Q_PATCH`), que recorta e aplica
`opacity`. O passe da tela não é interrompido. Região com o mesmo conteúdo de uma do quadro anterior não é refeita, também quando ela anda na tela, como ao rolar; sem filtro na tela não há textura,
passe nem programa a mais. Qualquer valor diferente de `none` faz da caixa um contexto de empilhamento e o bloco que contém o que é `fixed` e
`absolute`. Fora: `url()`. Por que assim, custos e limites: `UI_FILTERS_DECISION.md`.

**`<dialog modal>`** (`modals.ts`). O nó e o que fica atrás dele (`::backdrop`, o primeiro filho) levam `B_TOP`: `placeOutside` os mede pela janela, qualquer que seja o elemento em
volta, `walk` os pula, e `paintFrame` os pinta depois da página, na ordem de `Tree.tops`, com o recorte e a opacidade da janela. Sem modal aberto a lista é vazia e não há nada a
mais por quadro.

O que há de fixo por quadro: 64 regiões de filtro, 65.536 quads, 256 recortes, 128 matrizes, 256 grupos, 4.096 imagens.

## 9. Entrada

`QuadWindow.screen` recebe o que o host manda: `pointer`, `wheel`, `key`, `insert`/`compose`/`commit`, `cover` (altura do teclado). Coordenada em
px da página. `Screen.at` usa `nodeAt`, que percorre a MESMA ordem e os mesmos recortes da pintura com um ponto no lugar da tela: o que se vê
por cima é o que recebe o toque.

- Toque que anda menos de 8 px é clique; acima disso o gesto é da caixa que rola, e o clique não acontece.
- `callApp` roda o handler numa transação. Erro no handler não derruba o app: sai no log como `uncaught Nome: mensagem`. Erro ao COMPOR ou
  pintar não é engolido.
- `onPointerDown`/`Move`/`Up`/`Cancel` recebem todos os dedos e o mouse, borbulhando, e `touch-action` decide o que rola
  ([TS_NATIVE_UI_INPUT_FLOW.md](TS_NATIVE_UI_INPUT_FLOW.md) §7).
- Com um modal aberto, `at` percorre só ele, e um ponto fora dele é do próprio `<dialog>` (como o `::backdrop` no Chrome). O dedo que estava na página é cancelado quando ele abre. O
  voltar do sistema passa por `Screen.closeModal` antes de `back()`.
- `click` procura `onClick`/`onPress` do elemento para cima, e resolve `<label>`, caixa de marcar e campo.

### 9.1 Mais de uma janela

A tela com `presentation: "modal"` ou `"transparentModal"` (`route-modals.ts`) abre num `<dialog open modal>` por cima da página, com um `Route` só dela (endereço, parâmetros, histórico e
opções). `push`, `back` e os outros agem no modal de cima; `usePathname`, `useParams` e os demais leem o `Route` do componente que os chama, então a página de trás continua com o endereço
dela. Esc e o voltar do Android voltam dentro do modal e, na primeira tela dele, o fecham. `replace` para uma tela comum fecha o modal e a abre na página; `dismissAll` fecha todos. A
animação vem de `route-css.ts`, antes do CSS do app, e o conjunto só entra no app cujo texto pede (`opensRoutesInModals`). O roteador não conhece janela nem modal: só o gancho
`registerRouteOpener`.

`Tabs` e `Drawer` (`route-panes.ts`) dão a cada tela do layout um `Pane`: um `Route` com o endereço dela e uma linha própria dos layouts de dentro. O histórico é um só, o do `Route`
que tem o layout (`holder`). Trocar pela barra ou pela lista põe a primeira tela atrás da escolhida, então voltar passa por ela; `push` para outra tela é um passo comum. A tela que não
aparece continua na árvore com `display: none`: não recompõe, não entra no layout e não custa por quadro. Quando uma página de fora do layout abre por cima dele, o layout inteiro fica na
árvore do mesmo jeito (`Line.held`), enquanto houver no histórico para onde voltar. A tela só entra na árvore na primeira vez que aparece.

`animation` em `screenOptions` ou numa `Stack.Screen` (`route-cards.ts`, `cardsIn`) faz de cada página da `Stack` um cartão fora do fluxo, com o cabeçalho dentro. A página que saiu não
fica na árvore: é o `leaveClassName` do cartão que a mantém na tela até a animação acabar, então ela não tem sinais, toque nem rolagem. No `push` ela fica parada embaixo da que chega; no
`back` ela sai por cima da que volta. As abas em volta ficam com `display: none` só depois que a página de cima as cobriu. Sem `animation`, a árvore é a de sempre.

Os endereços são texto para o motor e tipo para o compilador: `push`, `replace` e `<Link>` recebem `Href` (`app-routes.ts`), que é `string` até o app ter `routes.d.ts`. Aí
`route-types.ts` declara em `AppRoutes`, no próprio programa gerado, os endereços das páginas daquela compilação, e atualiza o arquivo para o editor. Nada disso vai para o binário.
Quem recebe um endereço de fora usa `openPath`.

`openWindow(conteúdo, { title, width, height, onClose })` e a tela com `presentation: "window"` abrem outra janela do sistema (macOS e Windows). É o mesmo programa: um sinal que muda
numa janela aparece em todas. O código das janelas só entra no app cujo texto as usa (`app-sources.ts`).

```text
openWindow ─► WindowHost.open ─► fila ─► settleWindows (depois do que está rodando) ─► openSeat ─► janela do sistema, já com o primeiro quadro
host recebe evento ou vsync da janela ─► enterWindow ─► takeSeat ─► Screen/QuadWindow dela ─► enterWindow(de antes)
```

- **Uma trabalha por vez.** As tabelas, as letras e as imagens são de todas. Cada janela tem um pedaço da tabela de nós (`seats.ts`: 2^17 nós, contados do fim), a sua `Screen`, a sua
  rolagem e o seu campo com foco. Quem traz algo do sistema entra na janela e sai dela; entre duas chamadas, a que trabalha é a primeira.
- **Sinal que muda numa janela** acorda as outras por `onChangedWatchers`: o host pede um quadro a quem está atrasado (`isLate`). Janela sem mudança não desenha.
- **Endereço.** A janela de uma rota tem histórico próprio (`Route`, em `router.ts`): `usePathname`, `back` e `useRouter` são dela, e `back` na primeira página fecha. Um endereço que já
  tem janela vem para a frente.
- **Estilos.** Os registros de estilo não voltam um a um. Uma janela do mesmo tamanho e tema de outra das últimas 8 usa o livro de estilos dela (`bookOf`): abre sem calcular a cascata
  e não acrescenta nenhum. Quando a tabela recomeça (`resetLooks`), os livros guardados deixam de valer.
- **Fechar** devolve o pedaço da tabela, a página e o que a GPU tinha para ela. Fechar a primeira janela encerra o app.
- **Android e iOS:** `openWindow` é um modal que cobre a tela (`windows-in-page.ts`); a rota abre como página comum.

### Imagem da janela

`captureWindow({ maxWidth, quality })`, de `ts-native-ui/capture`, dá `{ url, width, height }`, com `url` em `data:image/jpeg;base64,…`. O código só entra no app cujo texto importa o módulo
(`takesPictures`, em `app-sources.ts`).

```text
captureWindow ─► QuadWindow.paint ─► record numa textura ─► copyTextureToBuffer ─► memória bruta ─► [outra thread] reduz, JPEG, base64 ─► promessa
```

- **Na hora da chamada.** Até a memória bruta é tudo síncrono, fora do quadro: o que o app muda na linha seguinte (abrir o painel de feedback) não sai na imagem. A tela não é lida: a
  janela pode estar coberta, e o sistema não pede permissão.
- **Tamanho.** A janela inteira em pontos do aparelho. Mais larga que `maxWidth` (1600), é reduzida até ele, e cada ponto é a média dos que cobre.
- **Qual janela.** A que está trabalhando (`QuadWindow.working`), senão a primeira.
- **Não sai na imagem** o que o sistema desenha por cima: `nativeView`, teclado, barra de título.

### Parâmetros e guardas de uma rota

O que o app usa está em `documentation/guide/routes.md`.

- **Qual página** (`routeAt`, em `routes.tsx`): de todas em que o endereço cabe, a que tem a parte escrita antes da parte aberta, da esquerda para a direita, qualquer que seja a ordem dos arquivos.
  `cleanPath` (`router.ts`) já tirou `.` e `..` do endereço.
- **Parâmetros** (`paramsAfter` e `setRouteParam`, em `router.ts`; as partes abertas vêm de `RouteHost.paramsOf`): `useParams` e `useLocalSearchParams` dão, pelo nome que têm no endereço, as partes abertas (`/terminal/[terminalId]`) e a consulta, já
  decodificadas. Com o mesmo nome nos dois, fica o do caminho. O que está malformado (`100%`) chega como está. `usePathname`, `useSegments` e o histórico continuam com o endereço como foi escrito.
- **Guardas:** `Stack.Protected` diz o que está aberto quando o layout roda, e ele só roda de novo no quadro seguinte. Se algo mudou no mesmo passo (`hasChangedWatchers`) e o endereço pedido está
  fechado pelo valor velho, a navegação o aceita e pede ao layout que diga as telas de novo (`addressToOpen`, `guardsAsked`). O layout roda antes da página: se ela ainda estiver fechada, sai do
  histórico sem ter rodado, e abre a primeira tela aberta. Sem mudança no mesmo passo, um endereço fechado é trocado na hora.

### A barra do app

`<AppBar>` (`ts-native-ui/app-bar`) põe a faixa de cima da janela na página: o fundo é o CSS dela, e o que o sistema tem ali (os três botões do macOS) fica com o lugar
livre. `<WindowControls />` desenha minimizar, maximizar e fechar só onde o sistema não desenha (Windows). `appWindow` (`ts-native-ui/app-window`) faz o mesmo por código. Sem `<AppBar>` na tela, a
janela volta a ter a barra do sistema. O código só entra no app cujo texto tem `AppBar` (`app-sources.ts`, `startBar` em `program.ts`).

```text
AppBar monta ─► BarHost.shown(true) ─► title-bar.ts do sistema muda a moldura depois do quadro ─► setBarRoom(esquerda, direita) ─► a faixa se ajusta
ponto da janela ─► barPartAt (ts-native-ui-gpu/bar-part) ─► arrasta | minimizar | maximizar | fechar | é da página
```

- **O que arrasta** é o que na faixa não ouve toque: vazio, texto, imagem. Botão, campo, link e o que tem `onClick` são da página. Com um modal aberto a janela ainda se move e fecha.
- **Windows** (`ts-native-ui-windows/src/title-bar.ts`): `WM_NCCALCSIZE` dá a faixa à página e `WM_NCHITTEST` diz ao sistema o que é cada ponto; bordas, sombra, encaixe e dois
  cliques continuam do sistema.
- **macOS** (`ts-native-ui-macos/src/title-bar.ts`): `fullSizeContentView` com a barra transparente; `performDrag` move e dois cliques aumentam. Em tela cheia o espaço dos botões some.
- **Android e iOS:** a página continua entre as barras do sistema, e a cor da faixa segue até o fim da janela: a de cima atrás do relógio, a `side="bottom"` atrás da linha
  de gestos. `barStrips` (`ts-native-ui-gpu/bar-strips`) acha a barra que encosta no fim da página de lado a lado e dá ao renderer (`QuadFrame.strips`) um retângulo para cada
  ponta; posição, toque, teclado e modal não mudam. O que o sistema escreve em cima fica claro ou escuro por ponta (`QuadWindow.light`, `lightBelow`). Vale a `background-color`:
  um degradê não continua, e a cor escrita junto dele é a que aparece. O `::backdrop` de um modal que cobre a página cobre as pontas também; ao lado dela, com o aparelho deitado, não. `appWindow` não faz nada.
- **`systemBars`** (`ts-native-ui/system-bars`): `hide("status" | "navigation" | "all")` e `show(...)`. No Android é o `WindowInsetsController` (antes da API 30, as marcas da
  janela, sem prova em aparelho; a navegação de três botões também não foi vista), só TypeScript, e a página cresce para o lugar livre; no iOS o controlador da janela responde ao sistema, e a linha de gestos é um pedido, não uma ordem. Nos
  computadores não faz nada.
- Só a primeira janela tem a barra do app; as de `openWindow` têm a do sistema.

**`<AppBar system title className>`** mantém a barra original do sistema e só diz como ela é. Na página vira um `<header>` fixo no topo, sem altura (a classe não muda isso), que leva a cor e o título.

```text
quadro que desenha ─► watchSystemBar (ts-native-ui-gpu/system-bar) lê a cor já resolvida e o título ─► mudou? ─► system-bar.ts do sistema pinta a janela
```

- **Quando olha.** Só num quadro que desenha, então a cor segue tema, `@media` e transição; montar, tirar ou trocar o título marca a página para o quadro seguinte. Página parada não faz nada. A barra é procurada só quando uma entra, sai ou muda de título; um quadro comum lê a cor e o lugar dela, sem criar objeto.
- **Texto.** Claro ou escuro pela mesma conta das pontas do celular (`QuadWindow.light`). Fundo com transparência é somado ao da página; sem fundo, a barra fica como a do sistema e só o título muda.
- **macOS** (`ts-native-ui-macos/src/system-bar.ts`): barra transparente sobre a cor da janela, e a aparência clara ou escura só na faixa, para os componentes do sistema na página não mudarem.
- **Windows** (`ts-native-ui-windows/src/system-bar.ts`): `DwmSetWindowAttribute` com a cor da barra e do texto (Windows 11). O 10 recusa as duas e fica com a barra clara ou escura.
- **Android e iOS:** é a faixa de `barStrips`, com altura zero na página. O título não aparece.
- Só a primeira janela é pintada: dentro de `openWindow` a barra fica a do sistema (KNOWN_ISSUES §708).
- Com um `<AppBar>` comum na tela, vale o comum. O código que pinta só entra no app com `AppBar` e a palavra `system` (`paintsSystemBar`). `children` com `system` é erro de tipo.

## 10. O que o host faz

O host é só janela: tamanho e áreas cobertas, entrada, teclado, área de transferência e o relógio do vsync. Ele chama `frame`, e o retorno diz
quando chamar de novo. Sem mudança, não há quadro: tela parada não usa CPU nem GPU.
No Android o quadro seguinte é pedido ANTES de desenhar e retirado se não for preciso: pedido depois, um quadro que usa quase todo o seu tempo
perde a próxima batida da tela, e a animação cai para a metade.

| | Janela | Superfície |
| --- | --- | --- |
| Android | `ts-native-ui-android/host/.../MainActivity.kt` | `quad-surface.android.ts` (Vulkan) |
| macOS | `ts-native-ui-macos/host/main.swift` | `quad-surface.ts` (Metal) |
| Windows | `ts-native-ui-windows/src/window.ts` (dentro do EXE) | `quad-surface.windows.ts` (D3D12) |
| iOS | `ts-native-ui-ios/src/window.ts` (dentro do programa) | `quad-surface.ts` (Metal) |

No iOS o app inteiro é um programa em TypeScript: a última instrução chama `UIApplicationMain`, que não volta. A janela nasce no aviso
`UISceneWillConnectNotification`, e a página é uma `UIView` feita por `UIView.implement` com uma `CAMetalLayer` dentro. O `CADisplayLink` fica parado e só anda
enquanto há quadro a desenhar; um `NSTimer` só, cuja hora muda, espera o quadro com atraso e o repouso da página; os timers do app acordam a thread principal
por `timer-thread.ts`. A coleta em pedaços anda por `dispatch_async_f` até uma função de `abi.c`, uma entrada no programa por pedaço: um bloco entraria duas
vezes, e ela recomeçaria sempre. Tela parada não acorda o processo.

No Android os módulos do programa rodam numa thread própria (`App.kt`), ao mesmo tempo que o sistema cria a Activity; `MainActivity` pede a biblioteca de
novo e espera o que faltar. Nada mais do programa roda antes de os módulos terminarem. Consequência: no topo de um módulo não há Activity nem o laço da
thread principal; objeto do Android que precisa deles nasce em função, componente ou `create`.

`packages/ts-native-ui-app/src/hosts.ts` monta o app para cada sistema; `scripts/run-example.ts` e `ts-native build|run` usam o mesmo caminho.

**Página parada** (`QuadWindow.rest`): primeiro o coletor; depois, um programa da GPU por vez dos que nenhum quadro pediu, guardados em arquivo no
Android (`WEBGPU_BACKEND.md` §4). O que a pessoa faz passa na frente.

**Coletor** (`quad-gc.ts`): cooperativo, em fatias depois que o quadro já está com a GPU ou quando nada se move. A fatia custa cerca de 1 ms e cresce
com o que a página criou enquanto a coleta anda (`OWED_BYTES`): quem recebe megabytes por quadro recolhe na mesma proporção (KNOWN_ISSUES §558). No meio do
movimento só começa uma coleta acima de 16 MB de lixo (`FRAME_BYTES`), ou de metade do que vive, se for mais. A marcação só anda em pedaços
com a tela quieta (`QuadWindow.rest`); se algo rodar entre dois deles, ela recomeça.

### A cor em volta da página

A página fica entre as barras do sistema, e a janela vai até a borda. O que sobra (atrás das barras no Android, a beirada ao redimensionar no Mac e no
Windows) tem a cor da caixa mais externa que cobre a página inteira (`Screen.backdrop`), como na web o fundo do `body` vai para a tela toda; sem uma,
branco. `QuadWindow` limpa a superfície com ela, e `MainActivity` escreve os ícones das barras escuros ou claros (`nativeLight`). Nada a declarar no app.

### Componentes do sistema (`nativeView`)

`nativeView({ create, update, destroy })` (`ts-native-ui/native`) faz de uma vista do sistema um elemento: recebe `className`, rola, é cortado
pelos cantos e fica sob menus da página. Um arquivo por sistema (`calendar.macos.ts`, `calendar.ios.ts`, `calendar.android.ts`, `calendar.windows.ts`), sem tocar
em host. Exemplo completo: `examples/native-view`, com o dia escolhido no calendário escrito na página. `create` devolve o objeto do sistema (`apple:`,
`android:`) ou o endereço dele (um `HWND`), e `update` e `destroy` o recebem de volta. O `nativeView` o segura enquanto o elemento existe,
e o devolve ao sistema depois do `destroy`.

```ts
export const Calendar = nativeView({
  create: (_props: { onPick: (day: string) => void }, now) => {
    const view = new CalendarView(activity);
    view.setOnDateChangeListener((_view, year, month, day) => { now().onPick(`${year}-${month + 1}-${day}`); });
    return view;
  },
});
```

- **Evento do componente:** chega depois do `create`, quando o elemento pode ter outras props; `now()` responde as de agora. No Windows,
  `onControl(view, (code, at) => ...)` de `native-app/win32` recebe o que o controle conta à janela (`WM_NOTIFY` e `WM_COMMAND`).
- **Quem pede o quadro:** o evento muda um sinal fora do quadro. `onChangedWatchers` avisa o `QuadWindow` na primeira mudança que ninguém viu ainda, e ele
  pede um quadro ao host (`NativeLayer.ask`). Só o app que tem componente liga isso.

- **A vista fica SOB a página, e a página é pintada aberta ali.** O buraco é um quad com os cantos da caixa; por isso recorte, sombra e menu por
  cima não precisam de nada especial. O toque segue a pintura: `Screen.nativeAt` diz se naquele ponto a página está aberta.
- **`settleNatives`** roda depois da pintura: cria quando o elemento entra na vista, chama `update` só com props novas, move e tira.
- **Página e componente têm que chegar à tela no mesmo quadro.** A superfície da GPU tem fila própria, então cada sistema junta os dois no que a
  janela compõe:

| | Como chegam juntos |
| --- | --- |
| macOS | A figura é uma IOSurface posta como conteúdo da camada, na mesma transação que move as vistas |
| iOS | A `CAMetalLayer` apresenta na transação que move as vistas (`presentsWithTransaction`) |
| Android ≥ 29 | A figura é um HardwareBuffer que a árvore de vistas desenha; antes disso, `SurfaceView`, que pode ficar um quadro atrás |
| Windows | GPU pronta, espera o monitor começar um quadro, move as janelas e apresenta (DirectComposition) |

No iOS as vistas ficam numa camada sem área segura: quem desvia das barras do sistema é a página, e uma vista que rola sob elas é só cortada.

Só o app que usa `nativeView` paga por isso. Limites: um componente dentro de um grupo translúcido não é cortado; a linha que sai de uma lista
virtual tem o componente destruído e refeito; `--shot` mostra o buraco, não o componente.

## 10.1 O app aberto sem janela

Só o app cujo texto importa `native-background`, ou que depende dele e usa `navigator.serviceWorker`, leva este caminho (`worksUnseen`, em `app-sources.ts`; os outros saem iguais byte a byte).

- **macOS:** o sistema abre o mesmo binário com `--native-background…`; `main.swift` confere isso antes do `NSApplication`, roda os módulos e segue num laço sem janela.
- **Windows:** o mesmo `.exe` com o mesmo argumento; `opened()` responde, e no lugar da janela roda `runUnseen` (`unseen.ts`): mensagens e relógio.
- **Android e iOS:** o sistema abre o processo do app sem Activity ou sem cena. `driveBackground` entrega ao pacote quem dá um turno ao programa, e o pacote o chama por um relógio do sistema só
  enquanto há trabalho.
- Permissões, serviços e chaves do `Info.plist` vêm de `whenExtended` (`native:link`), pelo `.link.json`; `hosts.ts` e o `build.gradle.kts` os põem no app sem saber de que pacote são.

## 11. Contratos que não se quebram

1. **Tela alterada = tela feita do zero.** Depois de qualquer sequência de ações, nós, quads e alvos de toque são iguais aos da página montada
   no mesmo estado. Conferido por `as-new.ts` (seção "Tela alterada" de [SCENE_TEST_API.md](SCENE_TEST_API.md)).
2. **CSS é o do W3C, e o juiz é o Chrome.** Diferença é defeito do motor, registrada em `scripts/ui-chrome.known.json` só com motivo.
3. **Medida do texto = desenho do texto.** Mesma tabela de avanços ([texto](TS_NATIVE_UI_TEXT_FLOW.md)).
4. **O que se vê por cima recebe o toque.** Pintura e busca usam o mesmo percurso.
5. **Trabalho segue a mudança.** Teste de custo conta nós escritos e caixas arrumadas (`expectWorkToRespect`), não tempo.
6. **Nenhum nome de UI no compilador nem em `native-webgpu`.**
7. **As tabelas são uma só por processo.** Cada janela tem um pedaço delas e só uma trabalha por vez (§9.1).

## 12. Onde procurar um defeito

| O que se vê | Primeira pergunta | Onde |
| --- | --- | --- |
| Tamanho ou posição errada | Difere do Chrome? `bun run test:ui-chrome <exemplo>/<tela>` | `styles.ts` (valor) ou `layout.ts` (conta) |
| Certo ao abrir, errado depois de mexer | `firstDifference` de `as-new.ts` acha a menor sequência | `tree.ts`, `restyle.ts`, `update.ts` |
| Cor, sombra ou canto errado | O quad está certo (`scene.expectPaint`)? | `looks.ts`/`paint.ts`; se o quad está certo, `quad-shader.ts` |
| Certo no Bun, errado no app | Compile a fixture: `bun run check:ui -- <parte do id>` | compilador |
| Toque não chega | `scene.expectHitTest` | `nodeAt` em `paint.ts` |
| Lento | Quantos nós escritos e caixas arrumadas? | seções 5 e 6 |

## 13. De onde vêm as escolhas

- Recalcular só o que depende da mudança, com corte quando o resultado é igual: Adapton (Hammer et al., PLDI 2014) e os sistemas de layout
  incremental do Servo e do Chrome. Aqui o corte é `reaches`, em `update.ts`.
- Dados em registros contíguos, com índice no lugar de ponteiro, em vez de objetos por elemento: é o que dá custo por elemento perto do de C.
- Pintar tudo por quadro na GPU com instâncias, sem camadas guardadas: caminho de motores de jogo, WebRender e GPUI.
- Curva de arremesso: a do `OverScroller` do Android.
