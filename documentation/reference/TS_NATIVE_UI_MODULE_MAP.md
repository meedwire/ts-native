# TS Native UI: mapa dos módulos

O que cada arquivo faz, na ordem em que ele entra na cadeia de [TS_NATIVE_UI_API_FLOW.md](TS_NATIVE_UI_API_FLOW.md). O teste
`packages/ts-native-ui-engine/src/module-map.test.ts` falha se um arquivo não estiver aqui, se este documento citar um que não existe ou se
um arquivo não for importado por ninguém.

Quem depende de quem (nunca o contrário):

```text
app ──► ts-native-ui ◄── ts-native-ui-engine ──► ts-native-ui-css
                             ▲
        ts-native-ui-gpu ────┘ ──► native-webgpu (não conhece a UI)
             ▲
        hosts: android (Kotlin) · macos (Swift) · windows (TS)
```

## `ts-native-ui`: o que o app importa

| Arquivo | O que faz |
| --- | --- |
| `index.ts` | Nomes públicos |
| `signals.ts` | Sinais, calculados, efeitos, transação, e a fila de quem precisa ser refeito no próximo quadro |
| `app-bar.ts` | `AppBar` e `WindowControls`, e o que a janela diz à barra: o lugar livre de cada lado e se está maximizada |
| `app-window.ts` | `appWindow`: minimiza, maximiza e fecha a janela por código |
| `capture.ts` | `captureWindow`: a imagem da janela. Quem a faz é o renderer, que se registra aqui |
| `system-bars.ts`, `system-bars.android.ts`, `system-bars.ios.ts` | `systemBars`: esconde e mostra as barras do celular |
| `hidden-bars.ts` | Quais delas o app escondeu, para a janela do iOS, que é perguntada pelo sistema |
| `focus.ts` | `focusOn("#id")`: o app dá o foco a um elemento |
| `scroll.ts` | `scrollTo("#id", { left, top, behavior })`: o app rola uma caixa |
| `keys.ts` | `onKey()`: as teclas para o app, antes do que fazem sozinhas. A lista de quem ouve e a ordem |
| `errors.ts` | `onError()`: o que o app lançou e ninguém tratou. O motor conta por `tellError` |
| `visibility.ts` | `isAppVisible()`: se a pessoa vê o app agora. Um relógio que ninguém vê não precisa andar |
| `work.ts` | `takeWork()` e `onStall()`: quanto tempo a thread da tela fica ocupada de cada vez. O programa marca o começo e o fim de cada quadro, clique e tecla |
| `nodes.ts` | O que o JSX vira: elemento, fragmento, componente, sinal, lista. Leitura dos atributos |
| `jsx.ts`, `jsx-runtime.ts` | As funções que o compilador chama para cada JSX |
| `jsx-types.ts` | Atributos aceitos por elemento, para quem escreve o app |
| `events.ts` | O que cada handler recebe |
| `inline-style.ts` | `style={{...}}` virado em texto CSS |
| `router.ts` | Endereço atual, histórico, `Link`, parâmetros |
| `windows.ts` | `openWindow`: outra janela do app, e o que o host faz com ela (`registerWindowHost`) |
| `route-apart.ts` | O que janelas e modais de rota têm em comum: o endereço que abre fora da página ganha um histórico só dele |
| `route-windows.ts` | `presentation: "window"`: a tela abre numa janela com endereço e histórico próprios |
| `route-modals.ts` | `presentation: "modal"` e `"transparentModal"`: a tela abre por cima da página, que fica como estava |
| `route-cards.ts` | `animation` numa `Stack`: cada página é um cartão que passa por cima da anterior |
| `app-routes.ts` | Os endereços do app como tipo: `Href`, de `push` e `replace`, e `LinkHref`, de `<Link>` |
| `route-scope.ts` | De quem é o endereço que um hook lê: da página, de um modal ou de uma aba, pelo lugar do componente |
| `route-panes.ts` | Telas que ficam como estão enquanto outra aparece: o que `Tabs` e `Drawer` têm em comum |
| `tabs.ts` | `Tabs`: a barra que troca entre as telas de um layout |
| `drawer.ts` | `Drawer`: a lista lateral que troca entre elas, por cima da página ou fixa |
| `windows-in-page.ts` | Onde o sistema só tem uma janela: `openWindow` é um modal que cobre a tela |
| `native-host.ts` | JNIEnv e Activity para módulos nativos do app |
| `activity.ts` | entrega a Activity a `android:app`; fora do Android não faz nada |
| `activity.android.ts` | o mesmo, no Android: `provideActivity` de `android:host` |
| `native.ts` | `nativeView`: um componente do sistema como elemento da página |

## `ts-native-ui-react-native`: para trazer um app que já existe em React Native

A sintaxe do React Native sobre os elementos do `ts-native-ui`. É um pacote à parte: o motor não o conhece, e quem começa do zero não precisa dele.

| Arquivo | O que faz |
| --- | --- |
| `index.tsx` | `View`, `Text`, `Pressable`, `ScrollView`, `FlatList`, `Image`, `TextInput` |
| `style-sheet.ts` | `StyleSheet` e o que `style` aceita: um estilo, uma lista deles ou nada. |
| `style.css` | O ponto de partida deles (`View` é coluna flex, como no React Native) |

## `ts-native-ui-react`: para trazer um app que já existe em React

Os hooks guardam o estado em `OwnerScope.state`; quem decide qual componente continua é o `box-tree/instances.ts` do motor. O desenho está em
[REACT_LIBRARIES.md](REACT_LIBRARIES.md).

| Arquivo | O que faz |
| --- | --- |
| `index.ts` | O que o app importa de `react`: cada nome e o `React` do default |
| `react.ts` | Os mesmos nomes, para o default juntar |
| `jsx-runtime.ts` | O JSX, para `jsxImportSource: "react"` |
| `instance.ts` | O que cada componente guarda, por ordem de chamada, e a hora de cada efeito |
| `hooks.ts` | `useState`, `useReducer`, `useEffect`, `useLayoutEffect`, `useMemo`, `useCallback`, `useRef` |
| `context.ts` | `createContext`, `useContext` |
| `store.ts` | `useSyncExternalStore`, `useId` |
| `component.ts` | `memo`, `ErrorBoundary` |
| `types.ts` | `ReactNode`, `FC`, `PropsWithChildren` e os outros tipos |
| `same.ts` | A comparação do `Object.is` e a das dependências |

## `ts-native-ui-css`: texto CSS para valores

| Arquivo | O que faz |
| --- | --- |
| `index.ts`, `types.ts` | Nomes públicos e tipos |
| `stylesheet/parse-stylesheet.ts` | `parse(css)`: anda pela folha e pelas regras com `@` |
| `stylesheet/source.ts` | Comentários, espaços, começo e fim de bloco |
| `stylesheet/logical-sides.ts` | `margin-inline`, `border-block`... em duas declarações |
| `stylesheet/rules.ts` | Seletores e bloco de uma regra, `@font-face` |
| `stylesheet/declarations.ts` | Uma declaração; atalhos divididos nas propriedades longas |
| `stylesheet/keyframes.ts` | `@keyframes` |
| `stylesheet/media.ts` | `@media`: leitura, e avaliação para um tamanho de janela |
| `stylesheet/supports.ts` | `@supports`, avaliado na leitura |
| `selectors/parse-selector.ts`, `selectors/parse-components.ts`, `selectors/runtime.ts` | Texto de seletor para partes |
| `selectors/matcher.ts` | O único lugar que decide se um seletor casa |
| `selectors/nested.ts` | Seletor de uma regra dentro de outra (`&`) escrito como se estivesse fora |
| `selectors/state-bits.ts` | Bits de `:hover`, `:active`, `:focus`, `:checked`... |
| `defaults/tag-defaults.ts` | Estilo do navegador por tag, em texto CSS lido na primeira vez que a tag aparece. O das tabelas só entra com `useTables` |
| `values/parse-value.ts` | Escolhe a leitura pela propriedade |
| `values/properties.ts`, `values/factories.ts` | Classes de propriedade; criação dos valores |
| `values/logical.ts` | Nomes lógicos (`inline-size`, `margin-block-start`) para os físicos |
| `values/viewport-unit.ts` | `dvh`, `svw`, `vi`... como `vh`/`vw` |
| `values/color-spaces.ts` | Contas entre sRGB, HSL, HWB, Lab, LCH, OKLab, OKLCH, P3, XYZ... |
| `values/parse-length.ts`, `values/parse-number.ts`, `values/parse-math.ts` | Medidas, números, `calc()`/`min()`/`max()`/`clamp()`/`round()`/`abs()` |
| `values/parse-color.ts`, `values/color-keywords.ts` | Cores |
| `values/parse-grid.ts` | Trilhas, áreas, linhas e atalhos de `display: grid` |
| `values/parse-border.ts`, `values/parse-outline.ts`, `values/parse-background.ts`, `values/parse-flex.ts`, `values/parse-list.ts`, `values/parse-text.ts`, `values/parse-animation.ts`, `values/parse-content.ts`, `values/parse-clip.ts` | Os atalhos de cada família, o `content` e o `clip-path` |
| `values/touch-action.ts` | `touch-action`: os eixos que o dedo pode rolar; `rules.ts` descarta a que não vale |
| `values/custom-properties.ts` | `--nome`, `var()`, `env()` |
| `utils/char.ts`, `utils/split.ts`, `utils/string.ts` | Caracteres, divisão no nível de cima, texto |

## `ts-native-ui-engine`: o motor

### Tela em tabelas (`box-tree/`)

| Arquivo | O que faz | É chamado por |
| --- | --- | --- |
| `box-tree/memory.ts`, `box-tree/memory.macos.ts`, `box-tree/memory.ios.ts`, `box-tree/memory.windows.ts` | Reserva faixas de memória zerada que só ocupam o que é escrito | todas as tabelas |
| `box-tree/memory-fault.windows.ts` | No Windows, traz a página de memória na primeira escrita | sistema |
| `box-tree/tables.ts` | Forma dos registros de nó e de estilo; mover e soltar faixas | motor inteiro |
| `box-tree/calendar.ts` | Conta de dias civis (bissexto, semana, virada de mês e de ano) e o texto `AAAA-MM-DD` e `HH:MM`, sem fuso | `dates` |
| `box-tree/dates.ts` | `<input type="date">` e `"time"`: as partes no formato do idioma, o que o teclado escreve nelas, o calendário e as colunas de hora na lista do `<select>`. Só entra no app com um deles (`useDates`) | `screen`, `tree` (por `setSelects`) |
| `box-tree/cascade.ts` | Regras da folha em lista de propriedades longas, e quais alcançam um elemento | `styles` |
| `box-tree/ready-sheet.ts` | Relê a folha que o compilador já leu; as declarações, regra por regra | programa, `cascade` |
| `box-tree/styles.ts` | Da cascata ao registro de estilo; tipos de elemento (`StyleKind`), `StyleBook` | `compose`, `restyle` |
| `box-tree/looks.ts` | Cores, sombras e gradientes de um estilo | `styles`, `paint` |
| `box-tree/filters.ts` | Os passos de `filter` e `backdrop-filter` de um estilo: as funções de cor seguidas numa matriz só, desfoque e sombra | `styles`, `paint`, `raster` |
| `box-tree/shapes.ts` | A forma de um `clip-path`: a lista das que os estilos usam e onde uma cai numa caixa | `styles`, `paint` |
| `box-tree/backgrounds.ts` | Camadas de fundo: a lista de um estilo, e o tamanho e o lugar dos ladrilhos de uma camada | `styles`, `paint`, `tree` |
| `box-tree/compose.ts` | JSX para nós, em ordem de documento | `tree` |
| `box-tree/gauge.ts` | O que um elemento tem dentro sem a página escrever: a barra de `<progress>` e `<meter>` (quanto encheu, e o desenho do navegador) e o triângulo do `<summary>` | `compose`, `styles` |
| `box-tree/text.ts` | Mede um texto uma vez e o divide onde a linha pode quebrar | `compose`, `layout` |
| `box-tree/icon-words.ts` | O nome de um ícone como uma letra só, nos apps com fonte de ícones | o programa do app, `styles` e `text` |
| `box-tree/ink.ts` | O desenho de cada letra no tamanho em px que ela tem na tela, e a folha com os que estão em uso; os da sombra do texto, fora de foco | `paint` |
| `box-tree/outlines.ts` | Lê o contorno das letras de uma fonte e o preenche num tamanho | `ink`, `sheet-texels` |
| `box-tree/sheet-texels.ts` | Os texels do que entra na folha: contorno, letra do sistema ou figura | `raster`, `quad-renderer` do `ts-native-ui-gpu` |
| `box-tree/system-letters.ts` | A letra que nenhuma fonte do app tem: pergunta a medida e o desenho ao sistema uma vez, por quem se registrou | `text`, `ink`, `paint` |
| `box-tree/soften.ts` | Desfoca um glifo ao levá-lo para a folha (`text-shadow`) | `sheet-texels` |
| `box-tree/pictures.ts` | Imagens e SVG da página, por número: tamanho, leitura, o que está na GPU | `compose`, `paint`, `screen` |
| `box-tree/near.ts` | Quais imagens da rede que ninguém viu estão perto de aparecer (a distância é `awayOf`, de `paint.ts`); só entra no app que mostra uma | `far-line.ts` |
| `box-tree/solid.ts` | Diz, na thread que decodifica, se algo aparece através da imagem | `quad-picture-thread.android.ts`, `quad-picture-thread.windows.ts`, `picture-thread.ts` (macOS), `quad-pictures.ts` |
| `box-tree/natives.ts` | Componentes do sistema: cria, atualiza, põe no lugar e tira, depois de cada pintura | `pictures`, `tree`, `quad-window` |
| `box-tree/layout.ts` | Tamanho e posição de toda caixa: blocos, linhas, flex, grid | `tree`, `update` |
| `box-tree/field-lines.ts` | Onde está o texto de um campo: parágrafos do `<textarea>`, linhas vistas, coluna e índice | `screen` |
| `box-tree/text-input.ts` | O que o sistema de texto do iOS pergunta e muda no campo em foco: texto, seleção, lugar de cada índice e o que o campo pede ao teclado | host do iOS |
| `box-tree/fragments.ts` | Caixas de cada linha e pilha dos layouts em andamento | `layout`, `paint` |
| `box-tree/grid-tracks.ts` | Contas de uma grade: que células cada item ocupa e a largura das trilhas | `layout` |
| `box-tree/ordinals.ts` | Os números das listas (`<ol>`, `list-style-type`), escritos nas caixas de marcador quando itens entram, saem ou mudam. Só entra no app com uma lista (`useLists`) | `tree` (por `setNumbering`) |
| `box-tree/table-layout.ts` | Colunas, linhas e células de uma tabela. Só entra no app que mostra uma (`useTables`) | `layout`, `update`, `paint` (por `setTables`) |
| `box-tree/table-walk.ts` | Andar pelas linhas, grupos e células de uma tabela, escritas ou não | `table-layout`, `table-borders` |
| `box-tree/table-borders.ts` | `border-collapse: collapse`: a borda que vence em cada aresta, o que a célula tem dela e a pintura. Refeita só quando uma borda, linha ou coluna muda | `table-layout`, `table-styles` |
| `box-tree/table-styles.ts` | Que parte da tabela cada caixa é, pelo `display`, e o que isso muda no estilo dela | `styles` (por `setParts`), `table-layout` |
| `box-tree/out-of-flow.ts` | Absolutos e fixos, depois do resto; posição final na página | `layout`, `update` |
| `box-tree/tree.ts` | A tela viva: lugares, troca de conteúdo, estados, o que manter | `screen` |
| `box-tree/instances.ts` | A tela que diz qual componente continua, para quem guarda algo com cada um. Só entra no app que importa `ts-native-ui-react` | `ts-native-ui-react` |
| `box-tree/update.ts` | Refaz o layout só até onde a mudança chega | `tree` |
| `box-tree/letter-case.ts` | Refaz as letras de quem ganha ou perde um `text-transform` por um estado ou uma animação, a partir do que o app escreveu. Só entra no app que diz `text-transform` (`useLetterCases`) | `compose`, `restyle` (por `setLetterCases`) |
| `box-tree/restyle.ts` | Dá a um elemento e ao seu conteúdo o estilo de outro estado | `tree`, `keyframes` |
| `box-tree/transitions.ts` | `transition` | `tree` |
| `box-tree/keyframes.ts` | `animation` | `tree` |
| `box-tree/modals.ts` | O `<dialog modal>`: qual responde, quem tinha o foco antes dele, e como se pede para fechar | `screen`, `tree` |
| `box-tree/legend.ts` | O `<legend>` na borda de cima do seu `<fieldset>`, com o conteúdo abaixo; só entra no app que tem um (`useLegends`). | `layout`, `paint` (por `setFrames`) |
| `box-tree/select.ts` | O `<select>`: qual opção mostra, a lista aberta por cima da página, e o que o ponteiro e o teclado fazem nela; a mesma lista mostra o `<datalist>` de um `<input list>`. Só entra no app com um deles (`useSelects`) | `screen`, `tree` (por `setSelects`) |
| `box-tree/seats.ts` | Um lugar por janela na tabela de nós, qual delas trabalha agora e os livros de estilo que elas dividem; só entra no app que abre janela | `quad-windows` |
| `box-tree/leaving.ts` | Quem saiu da tela e ainda anima (`leaveClassName`): quem pode ficar e em que caixa | `tree` |
| `box-tree/lists.ts`, `box-tree/list-heights.ts` | Linhas existentes de uma lista longa; soma das alturas | `tree` |
| `box-tree/scroll.ts` | Até onde uma caixa rola; pontos de encaixe | `tree`, `screen`, `paint` |
| `box-tree/momentum.ts` | Curva do arremesso e velocidade do dedo | `screen` |
| `box-tree/paint.ts` | Tabelas para quads; e a mesma caminhada para achar quem está num ponto | `screen` |
| `box-tree/screen.ts` | Janela com uma página: entrada, foco, relógio, handlers | `QuadWindow`, testes |
| `box-tree/pointers.ts` | Pointer Events (`onPointer*`, captura) e `touch-action` | `screen` |
| `box-tree/page-scroll.ts` | Página que abre começa no início; a que volta, onde estava | `screen`, `routes` |
| `box-tree/routes.tsx` | Página de cada endereço, mantendo o layout comum | programa gerado |
| `box-tree/as-new.ts` | Para testes: a tela alterada é igual à feita do zero? | testes |
| `box-tree/raster.ts` | Para testes: o que a GPU deve mostrar com estes quads | testes |

### Contas puras e texto

| Arquivo | O que faz |
| --- | --- |
| `index.ts` | O que um app pode pedir ao motor: o texto de um campo pelo id |
| `motion-timing.ts`, `motion-values.ts` | Curvas de easing, tempo de animação, mistura de valores |
| `transform-spec.ts`, `decoration-spec.ts` | Leitura de `transform`, gradientes e sombras |
| `filter-spec.ts` | Leitura de uma lista de filtros, e a mistura de duas |
| `image-source.ts`, `image-policy.ts` | Arquivo de um `srcset`; de onde uma imagem pode vir |
| `input/text-editing.ts` | Edição de texto: cursor, seleção, composição, desfazer |
| `text/faces.ts`, `text/generated/bundled-font-metrics.ts` | Fontes embutidas, com medidas e contornos (`scripts/generate/gen-font-metrics.ts`); escolha por família e peso; quem empresta a letra que falta |
| `text/app-fonts.ts`, `text/app-font-types.ts` | Fontes do app (`@font-face`) |
| `text/translit.ts` | Que glifo representa um caractere que a fonte não tem |
| `text/letters.ts` | O que é uma letra para quem lê (grafema) e onde a linha pode acabar entre ideogramas e emoji; o campo e a medida usam a mesma regra |
| `text/chunks.ts` | Junta pedaços de texto sem copiar cada byte muitas vezes |
| `svg/svg-document.ts`, `svg/svg-style.ts`, `svg/svg-path.ts` | Texto SVG para formas |
| `svg/svg-table.ts`, `svg/svg-raster.ts` | Contornos em memória, o contorno de um traço e o preenchimento deles |
| `svg/svg-marks.ts` | O desenho como marcas: retângulos cheios e máscaras só das bordas; e as marcas juntas numa textura |
| `svg/svg-registry.ts` | Cada desenho uma vez |
| `svg/svg-coverage.ts` | Para testes: quanto de cada pixel um contorno cobre |


## `ts-native-ui-gpu`: quads para a GPU

| Arquivo | O que faz |
| --- | --- |
| `quad-window.ts` | Tudo o que um host chama; um quadro do começo ao fim |
| `quad-windows.ts` | As outras janelas do app: abre e fecha depois do que está rodando, e põe uma por vez a trabalhar |
| `window-capture.ts`, `capture-shrink.ts`, `capture-thread.ts` | `captureWindow`: desenha a página numa textura, a GPU a deixa no tamanho pedido (o passe de redução dos desfoques) e só esses pontos voltam; o JPEG sai noutra thread. Os programas da GPU se fazem quando a tela está parada. Só no app que importa `ts-native-ui/capture` |
| `quad-surface.ts`, `quad-surface.android.ts`, `quad-surface.windows.ts` | A janela do sistema |
| `quad-picture-file.android.ts`, `quad-picture-file.windows.ts` | Imagem do app ou baixada: o tamanho na hora, os pontos por uma thread |
| `quad-pictures.ts` | Traz as imagens da página: abre as do app e as que chegaram, recolhe as decodificadas e devolve a textura das que saíram da tela |
| `far-line.ts` | As imagens da rede: quais pedir e quando (à vista, depois as próximas), quantas por servidor, o que falhou de novo mais tarde, e os últimos bytes baixados; só entra no app que mostra uma |
| `far-pictures.ts` | Baixa uma imagem da rede (`fetch`); só entra no app que mostra uma |
| `quad-picture-thread.windows.ts`, `quad-picture-thread.android.ts` | Decodificação de imagem fora da thread da interface |
| `quad-renderer.ts` | Envia as tabelas do quadro, faz os desenhos e cria cada programa quando é preciso |
| `quad-frame.ts` | O que o quadro leva do motor para a GPU, e o tamanho de cada registro |
| `bar-part.ts` | De um app com `AppBar`: o que um ponto da janela é da barra (arrasta, um botão, ou é da página) |
| `bar-strips.ts` | De um app com `AppBar`: a cor da faixa atrás do relógio e da linha de gestos |
| `system-bar.ts` | De um app com `<AppBar system>`: a cor, o contraste e o título da barra da janela, e quando mudaram |
| `quad-filters.ts` | Pinta a região de cada filtro numa textura, passa pelos passos e guarda o resultado que não mudou, também quando ele anda na tela; só existe depois do primeiro filtro |
| `quad-shader.ts`, `generated/quad-spirv.ts`, `generated/filter-spirv.ts`, `generated/quad-dxbc.ts`, `generated/filter-dxbc.ts` | Os programas da GPU, os dos filtros num módulo à parte; deles prontos, o SPIR-V (`scripts/generate/gen-quad-spirv.ts`) e o DXBC do Windows (`scripts/generate/gen-quad-dxbc.ts`, que compila num PC) |
| `quad-gc.ts` | Quando coletar o lixo |
| `arena.ts`, `arena.macos.ts`, `arena.ios.ts`, `arena.windows.ts` | Memória bruta para envio |

`packages/ts-native-ui-gpu/tools/quad-page.ts` desenha na GPU do Mac um quadro guardado em arquivo (`scripts/ui-chrome.ts --gpu`); `emoji-scenes.tsx` compara o emoji na GPU com `raster.ts` (`quad-emoji.ts` no Mac, `quad-emoji-art.ts` no Android) `away-scenes.tsx` tira e devolve uma foto (`quad-away*.ts`) e `quad-kept.tsx` conta os filtros feitos de novo ao rolar.

## `ts-native-ui-app`: do app ao programa e ao pacote de cada sistema

Roda no Bun, na máquina de quem compila. Está no alto da pilha: conhece o compilador, o motor e os hosts; nenhum deles o conhece.

| Arquivo | O que faz |
| --- | --- |
| `index.ts` | Porta de entrada chamada pelo compilador |
| `entry.ts` | Lê do app o componente, as folhas e as fontes |
| `program.ts` | Escreve o programa: páginas, CSS e as funções que o host chama |
| `check-css.ts` | Recusa, com arquivo e linha, o CSS que o motor leria e não usaria; só na compilação |
| `write-sheet.ts` | Escreve a folha lida (seletores, mídia, declarações) no formato que o motor lê (`ready-sheet`) |
| `engine-in-bun.ts` | Dá ao Bun do compilador os módulos `native:` que o motor pede, para rodar `write-sheet` e `check-css` |
| `app-font-module.ts` | Fontes de `@font-face` como dado |
| `font-bake/bake.ts`, `font-bake/outlines.ts`, `font-bake/ttf-reader.ts` | TTF para medidas e contornos |
| `font-bake/font-file.ts` | TTF, WOFF ou WOFF2 para o TTF que o leitor lê |
| `font-bake/join-fonts.ts` | Os arquivos de uma face (`unicode-range`) como uma fonte só |
| `font-faces.ts` | Os `@font-face` do CSS, o arquivo de cada um e as letras e ícones que o app cita |
| `font-bake/raster.ts` | Para testes: outro desenho dos contornos, com que se compara o do motor |
| `app-sources.ts` | O texto que o app escreveu, para o que só entra quando ele usa (`<a>`, SVG), e se um pacote dele desenha uma tabela |
| `route-types.ts` | `routes.d.ts`: os endereços das páginas de `app/` como tipo, para o compilador e o editor conferirem |
| `route-css.ts` | O CSS padrão das telas em modal, das que têm `animation`, de `Tabs` e de `Drawer`; vai antes do CSS do app, só no app que usa cada um |
| `svg-asset-module.ts` | Arquivos SVG citados no app |
| `packages.ts` | Onde está um arquivo de outro pacote, seja qual for a instalação |
| `hosts.ts` | Monta, abre e fotografa o app em cada sistema |
| `icon.ts` | O ícone do app nos tamanhos de cada sistema |
| `android-permissions.ts` | Os nomes de permissão que o Android conhece, para recusar um escrito errado em `ts-native.json` |
| `app-links.ts` | O esquema dos endereços do app (`meuapp://`): confere o nome e escreve o registro do `Info.plist` |
| `live/server.ts` | No computador, com `ts-native dev`: olha a pasta e leva o que mudou ao app aberto (`HOT_RELOAD.md`) |
| `live/kept.ts` | No computador: o que fica de um `ts-native dev` para o próximo (o app, as trocas e os arquivos de que vieram; `HOT_RELOAD.md` §5) |
| `live/client.ts` | No app de desenvolvimento: recebe código e folha de estilo e refaz a página. O build comum não o tem |
| `live/wire.ts`, `live/wire.android.ts` | A conexão e o carregar de biblioteca, pedidos ao sistema |

## Hosts

| Arquivo | O que faz |
| --- | --- |
| `packages/ts-native-ui-android/host/app/src/main/java/dev/nativets/ui/MainActivity.kt` | Activity, toque, teclado, vsync |
| `packages/ts-native-ui-android/host/app/src/main/java/dev/nativets/ui/App.kt` | Processo: carrega a biblioteca (os módulos) numa thread própria enquanto a Activity nasce |
| `packages/ts-native-ui-macos/host/main.swift` | Janela, entrada, relógio e modo de captura (`--shot`); chama o app pelo módulo `NativeApp`, que o compilador escreve |
| `packages/ts-native-ui-ios/src/window.ts` | Janela, toque, área segura e relógio no iOS, em TypeScript por `apple:UIKit` |
| `packages/ts-native-ui-ios/src/keyboard.ts` | Teclado, composição, menu de copiar e colar e a altura que o teclado cobre no iOS (`UITextInput`) |
| `packages/ts-native-ui-ios/src/timer-thread.ts` | Acorda a thread principal do iOS quando um timer vence |
| `packages/ts-native-ui-ios/src/native-layer.ts` | Põe, move e tira os componentes do sistema na janela do iOS |
| `packages/ts-native-ui-macos/src/pictures.ts` | Lê o tamanho de uma imagem no macOS e no iOS, do app ou baixada, e pede os pixels a uma thread |
| `packages/ts-native-ui-macos/src/picture-thread.ts` | A thread que decodifica a imagem por ImageIO |
| `packages/ts-native-ui-windows/src/window.ts` | Janela, entrada e relógio no Windows |
| `packages/ts-native-ui-{macos,windows}/src/extra-windows.ts` | As outras janelas do app: criar, desenhar, entrada, fechar. Só entra no app que as abre |
| `packages/ts-native-ui-{macos,windows}/src/title-bar.ts` | A barra do app no lugar da barra da janela. Só entra no app com `AppBar` |
| `packages/ts-native-ui-{macos,windows}/src/system-bar.ts` | Pinta a barra original da janela e põe o título. Só entra no app com `<AppBar system>` |
| `packages/ts-native-ui-windows/src/window-proc.ts` | Mensagens do sistema para inteiros de 32 bits |
| `packages/ts-native-ui-windows/src/child-proc.ts` | Mensagens de um componente do sistema: mouse sob a página e roda vão para a janela |
| `packages/ts-native-ui-{android,macos,windows}/src/native-layer.ts` | Põe, move e tira os componentes do sistema (`NativeLayer`) |
| `packages/ts-native-ui-{android,macos}/src/system-letters.ts` | Mede e desenha com a fonte do sistema a letra que nenhuma fonte do app tem (`SystemLetters`) |
| `packages/ts-native-ui-windows/src/unseen.ts` | O app aberto pelo sistema sem janela (`native-background`): só mensagens e relógio |
| `packages/ts-native-ui-windows/src/timer-thread.ts` | Acorda a janela quando um timer vence |

## Testes e ferramentas

| Arquivo | O que faz |
| --- | --- |
| `packages/ts-native-ui-test/src/scene.ts` | `describeScene`: monta, age, pergunta |
| `packages/ts-native-ui-test/src/scene-types.ts` | O que uma cena pode dizer e perguntar |
| `packages/ts-native-ui-test/src/scene-page.ts` | A página de um teste sobre o motor de verdade |
| `packages/ts-native-ui-test/src/scene-html.ts` | `scene.html` para elementos |
| `packages/ts-native-ui-test/src/scene-pixels.ts` | Perguntas sobre pixels |
| `scripts/dev/bun-engine-preload.ts`, `scripts/dev/bun-jsx-reactive.ts` | Rodam o motor no Bun sem compilar |
| `scripts/dev/bun-ui-harness.ts` | `test:ui` |
| `scripts/check-ui.ts` | `check:ui`: Chrome e fixtures compiladas |
| `scripts/filter-cost.ts` | Quanto custa um filtro na GPU deste Mac ou de um aparelho no `adb`, sem instalar nada |
| `scripts/ui-chrome.ts`, `scripts/lib/chrome.ts`, `scripts/lib/example-page.ts`, `scripts/lib/example-routes.ts` | Exemplos contra o Chrome |
| `scripts/run-example.ts` | Abre um exemplo num sistema |
