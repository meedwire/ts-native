# TS Native UI: rolagem e listas

Visão geral em [TS_NATIVE_UI_API_FLOW.md](TS_NATIVE_UI_API_FLOW.md). Arquivos: `screen.ts` (gesto), `scroll.ts` (limites e encaixe),
`momentum.ts` (arremesso), `lists.ts` e `list-heights.ts` (linhas), `paint.ts` (desenho e barras), todos em `packages/ts-native-ui-engine/src/box-tree/`.

## 1. Rolar é mudar um número

O lugar que rola guarda `x` e `y` em unidades de 1/64 px. A pintura soma esse número ao entrar na caixa. **Rolar não compõe, não aplica CSS e
não faz layout.** O quadro de rolagem custa o mesmo que qualquer outro: pintar o que está à vista.

```text
host: pointer(move) ─► Screen.drag ─► guarda a posição e a velocidade do dedo
host: frame(agora)  ─► Screen.move ─► goTo ─► Tree.scrollTo (limita em scrollRoom) ─► se for lista: linhas que faltam
                       tellScrolls ─► onScroll do app, no máximo uma vez por quadro
                       Screen.paint
```

O que está fora da tela não entra nessa conta, em qualquer lista, também em uma que não seja `FlatList`. Cada nó guarda **quanto o que ele tem sai
dele** (`goesPast` em `scroll.ts`): a pintura e a busca do toque (`nodeAt`) pulam a subárvore inteira quando a caixa, crescida dessa distância, está
fora da vista. Só escapa disso o que é posicionado por uma caixa de fora (`B_LETS_OUT`, marcado em `out-of-flow.ts`), não toda caixa `absolute`.
Quando os filhos vêm um abaixo do outro (`goesDown`), a pintura vai direto ao primeiro que está à vista (`firstBelow`) e para depois do último.

## 2. O gesto

| Momento | O que acontece |
| --- | --- |
| Toca | O elemento fica pressionado depois de 80 ms (`PRESS_AFTER`), para não piscar em quem só quer rolar. Se a caixa tocada voava, para ali, e esse toque não clica. O mouse, e o dedo fora dela, clicam enquanto ela segue |
| Anda mais de 8 px (`SLOP`) | Deixa de ser toque (`strayed`), mesmo que nada role e que o dedo volte. `scrollerFrom` procura, do ponto para cima, a primeira caixa que pode andar naquele sentido, também uma que o elemento faz para si (a lista de um `<select>`, as colunas da hora); sem nenhuma, a página. O eixo é o de maior movimento |
| `overscroll-behavior` | Uma caixa que rola (`auto`, `scroll` ou `hidden`) com `contain` ou `none` naquele eixo segura o gesto e a roda no fim dela: `scrollerFrom` não sobe dela, nem vai à página, mesmo sem ter o que rolar. Como no Chrome, `clip` e `visible` não seguram. As caixas de dentro continuam passando para ela |
| `touch-action` | O eixo que o CSS não deixa não rola, e aquele gesto não passa a rolar depois ([TS_NATIVE_UI_INPUT_FLOW.md](TS_NATIVE_UI_INPUT_FLOW.md) §7). Quem ouve `onPointer*` recebe `pointercancel` quando a rolagem leva o dedo |
| Segura e arrasta | A posição segue o dedo, descontados os 8 px |
| Solta | `glide`: a velocidade vem da reta que melhor passa pelos últimos 100 ms. Abaixo de 50 px/s não há arremesso |
| Voa | A posição é função só do tempo (`throwPart`): quadro atrasado cai no lugar certo, sem acumular erro. A curva é a do `OverScroller` do Android |
| O app pede (`scrollTo`) | Na hora, ou suave em 250 ms (`GLIDE`) a partir do próximo quadro. Um pedido novo no caminho parte de onde a caixa está; o dedo, a roda e a barra tomam o lugar |
| Roda ou trackpad | Anda na hora. 120 ms depois do último movimento (`QUIET`), encaixa em 250 ms (`GLIDE`) |

O host manda o tempo de cada ponto e o do quadro. Nada no motor lê relógio.

### Rolar pelo app

```ts
import { scrollTo } from "@meedwire/ts-native-ui";
scrollTo("#board", { left: 292, behavior: "smooth" });
```

É o `scrollTo()` do elemento no navegador, pelo `id`. `left` e `top` são em px desde o começo, o mesmo número do `scrollX` e do `scrollY` do evento; o que não vem fica
como está. Vai até onde o conteúdo vai, encaixa se a caixa encaixa, e a caixa ouve no `onScroll`. Só rola o que a pessoa também rolaria (`overflow` `auto` ou `scroll`), e
um `id` que não está na página não faz nada. A tela atende o pedido depois de recompor, então vale para uma caixa que só agora entra. Só uma caixa vai suave por vez: a
anterior chega ao destino na hora.

## 3. Limites e encaixe

`scrollRoom` mede até onde o conteúdo vai e fica guardado até o próximo layout. Conta caixas absolutas dentro da que rola, o padding do fim e a
margem dos filhos, e termina em px inteiro, como o `scrollHeight` do Chrome. O fim não conta deslocamento por `transform` (registrado em [KNOWN_ISSUES.md](KNOWN_ISSUES.md)).

`scroll-snap-type`, `scroll-snap-align`, `scroll-padding` e `scroll-margin`: `snapPoint` acha o destino, e o arremesso já nasce indo para ele.
A página inteira (raiz) não encaixa.

Uma caixa disposta do fim para o começo (`column-reverse`, `row-reverse`) abre no fim, com a posição em 0, e rola para posições negativas, até o
começo do conteúdo, como `scrollTop` no navegador (`startsAtEnd`, `withinRoom`). É como se faz uma conversa que abre na última mensagem.

Na pintura, a posição da rolagem é arredondada para pixels inteiros da tela (`snap` em `paint.ts`), como no Chrome: texto, imagem e SVG não mudam de
tamanho nem de fase enquanto rolam. A posição guardada e a que o app recebe continuam com a fração.

Rolagem dentro de rolagem em coluna flex pede `min-height: 0` no filho, como no navegador. `flex: 1` tem base `0%`, que em altura indefinida vale o
conteúdo; `flex: N` do React Native é `N 1 0px`.

## 4. Barras

`paint.ts` anota a caixa que rola ao entrar no conteúdo e desenha a barra depois dele: ao sair do fluxo ou, quando há camadas dentro da caixa
(`position`, `z-index`, `opacity`), depois da última delas (`endBars`). O que é de fora e fica sobre a caixa, como um menu, cobre a barra. `scrollbar-width` e `scrollbar-color` valem;
`none` tira a barra. Ela não ocupa largura do conteúdo.

Uma só aparência em todos os sistemas, a de indicador de celular: 4 px de largura (`thin`: 3), pontas redondas, 2 px de folga da borda, comprimento mínimo
de 32 px, cinza médio translúcido (`#808080a0`, visto no claro e no escuro) e sem trilho. O trilho só existe quando `scrollbar-color` lhe dá uma cor.
Com as duas barras à vista, nenhuma chega ao canto da outra.

A barra aparece quando a pessoa rola, fica 600 ms depois do último movimento (`BARS_STAY`) e some em 300 ms (`BARS_FADE`). `Screen.fadeBars` guarda
a opacidade na linha da caixa na tabela de rolagem; com ela em zero a caixa não é anotada na pintura e nenhum quadro é pedido.

**Com o mouse, a barra se pega.** Ela aparece e cresce para 8 px (`WIDE`) quando o mouse chega à faixa dela, fica enquanto ele estiver ali e some
como as outras depois. Arrastar o polegar leva o conteúdo, também com o mouse longe da barra, até soltar. Clicar na faixa fora do polegar traz o
meio dele para o ponto, e dali se arrasta. Enquanto a barra tem o mouse, a página não ouve nada: nem `onPointerDown`, nem clique, nem `:hover` ou
`:active` do que está embaixo. O dedo não pega a barra: o toque ali é da página. Uma caixa que não é da lista e está sobre a barra fica com o
mouse, e `scrollbar-width: none` não tem o que pegar.

`placeBar` é a única conta do lugar do polegar: a pintura (`paintBars`), a busca (`touchBar`, na mesma passada de `nodeAt`) e o arrasto (`intoThumb`,
`scrollOfThumb`) usam a mesma.

## 5. Listas longas

`FlatList` com `keyExtractor`, `estimatedItemSize` e um `nativeID`/`testID`, na vertical, vira um nó de lista: o motor recebe as chaves, uma altura
estimada e uma função que faz a linha. Sem isso, todas as linhas existem.

Com `scrollEnabled={false}` a lista não rola: ela tem a altura das linhas e quem rola é a caixa em volta, com o que houver antes e depois dela
(busca, filtros, avisos). As linhas que existem continuam sendo só as que estão à vista, contadas a partir dessa caixa. Uma lista em grupos é
uma lista só, com o título do grupo como mais uma linha.

```text
[ caixa vazia: altura das linhas de antes ]
[ linha 120 ] ... [ linha 131 ]            só estas têm nós
[ caixa vazia: altura das linhas de depois ]
```

- **Quais existem** (`rowsFor`): as que estão à vista entram no mesmo quadro. Meia tela à frente entra aos poucos, uma por quadro, para nenhum
  quadro ter mais trabalho que o vizinho. O que passou de uma tela de distância sai.
- **O que um quadro refaz** (`Tree.passRows`): só as linhas que entram e as que saem. As outras não são lidas nem copiadas. Todas são percorridas de novo
  (`Tree.replace`) quando a folha tem regra que lê o que são os irmãos (`a + b`, `a ~ b`, `:nth-of-type()`, `:nth-child(2 of .a)`: `CascadeSheet.siblings`),
  quando uma linha não é um elemento só e há regras de posição, durante uma troca de tamanho da janela, com um elemento de saída animada na página, ou quando a tela
  salta para um trecho sem linha em comum.
- **Alturas** (`list-heights.ts`): árvore de somas. Mudar uma altura ou achar a linha de um ponto custa log(n). Em 1.000 ou 100.000 linhas, rolar
  custa o mesmo.
- **Âncora**: quando uma altura medida difere da estimada, a primeira linha à vista fica onde está, e o resto se ajusta. O dedo nunca sente.
- **Dados novos**: a altura medida acompanha a chave da linha. A linha que continua com os mesmos dados é copiada, não refeita.
- **Regras de posição**: `:nth-child` e parentes contam as linhas todas, não só as que existem.
- **Largura nova**: todas as alturas voltam a ser estimativa.

## Rolagem e páginas

`page-scroll.ts`. A janela e as caixas de um layout ficam quando a página troca. Antes da troca, `Screen.settle` guarda a posição de tudo que rola
e contém a página, ou está nela, no lugar dela no histórico, e volta ao início; um arremesso em curso termina ali. O que rola ao lado da página,
como um menu do layout, fica onde está.
- `push` e `replace` para outro caminho: começa no início. O mesmo caminho com outra consulta (`?aba=2`) por `replace` não mexe na rolagem.
- `back`: volta para onde a pessoa deixou. Se o conteúdo ainda não chegou, vai até onde dá e completa quando ele chegar, a não ser que a pessoa role antes.
- Um modal e cada tela de `Tabs` ou `Drawer` têm um lugar próprio (`PagePlace`): a rolagem de dentro segue o histórico deles, e a página de trás não se mexe.
- Numa `Stack` com `animation`, a página que sai mantém a rolagem enquanto vai embora; só a que chega vai para o lugar dela.
- Quem rola é reconhecido pelo `id`, ou pela tag e classe e a ordem entre os iguais. O que rola dentro das linhas de uma lista não é guardado.

## 6. O que deixa a rolagem lenta

| Causa | Como se vê | Correção |
| --- | --- | --- |
| Regra com `+`, `~` ou `:nth-of-type()` em qualquer folha do app | `Tree.passRows` devolve `false`; o quadro em que entra linha custa todas as que existem | uma classe na linha, ou `:nth-child()` |
| Linha muito cara de compor | nós escritos por passo (`composer.newNode`) altos em `lists.test.ts` | menos nós por linha; é o único custo que cresce |
| `onScroll` que muda um sinal lido por componente grande | quadro com composição durante o arrasto | ler o sinal só no texto ou em um componente pequeno |
| Sombras grandes e transparências sobrepostas | tempo de GPU, não de CPU | menos camadas |
| Filtro refeito sem ter mudado | `QuadFilters.remade` acima do que entrou ou está cortado pela borda (`quad-kept.native.test.ts`) | no motor: a figura de um filtro vale onde quer que esteja na tela (`UI_FILTERS_DECISION.md`, item 6) |
| Função do pintor fora da pista numérica | bytes por quadro no heap com a página rolando; `NTSC_NUM_LANE_STATS=1` diz qual e por quê | no compilador (KNOWN_ISSUES §795) |
| Linhas que deixam uma caixa sair para outra de fora (`absolute` sem um `position: relative` na linha) | `nodesWalked` cresce com a lista (`culling.test.ts`) | `position: relative` na linha |
| Lista sem `estimatedItemSize` | todas as linhas compostas ao abrir | informar |

## 7. Medidas de referência (Redmi 720×1640, versão de release, 2026-12-22)

| | Quadros perdidos | CPU por quadro |
| --- | ---: | ---: |
| 1.000 linhas | 0,0% | 6,4 ms |
| Linhas profundas | 0,2% | 6,5 ms |
| Linhas de alturas mistas | 0,0% | 5,8 ms |
| Linhas ricas | 0,5% | 5,8 ms |

App de paridade, a mesma tela em três tecnologias: perdidos 0,47 a 0,95% aqui, 0 a 0,24% no RecyclerView e 1,42 a 2,15% no Compose; CPU por
quadro 3,9 ms contra 5,0 e 5,3 ms.

Lista de produtos de um app de verdade, com foto, preço e etiquetas em cada linha (2026-12-29, mesmo aparelho, arremessos seguidos): atrasados 7,6% antes e 0,7 a 1,0% depois; pior
quadro de 44 para 24 ms. O que atrasava era a foto e a letra nova esperando a GPU (KNOWN_ISSUES §638) e a linha trocada, que refazia tudo o que ela tinha (§5).

### Mac (M1, 60 Hz, 2027-01-01)

Um app de prova com oito telas; "antes" é a 0.0.9, e as duas versões rodaram alternadas, com o Mac calmo. CPU, GPU e bytes criados no heap são por quadro, sem janela (mediana, em ms). Os perdidos são numa janela de
verdade, com roda de 120 eventos por segundo e inércia: a soma das rodadas, de uns 196 quadros cada.

| Tela | CPU | GPU | bytes por quadro | rodadas | perdidos |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lista | 1,48 → 1,25 | 0,80 → 0,80 | 102.327 → 12.796 | 23 | 0 → 1 |
| Lista virtual | 0,97 → 0,67 | 0,80 → 0,80 | 100.795 → 14.264 | 4 | 2 → 2 |
| Muito texto | 2,12 → 0,77 | 0,64 → 0,65 | 462.721 → 12.820 | 4 | 1 → 3 |
| Imagens | 0,66 → 0,56 | 0,94 → 0,93 | 19.957 → 19.498 | 4 | 3 → 1 |
| Sombras, filtros e transparência | 3,18 → 1,73 | 10,81 → 4,51 | 219.788 → 43.421 | 15 | 13 → 3 |
| Rolagem dentro de rolagem | 2,09 → 1,43 | 0,69 → 0,68 | 136.236 → 36.905 | 4 | 5 → 3 |
| `fixed` e `sticky` | 1,62 → 0,87 | 0,64 → 0,64 | 128.658 → 12.334 | 4 | 5 → 1 |
| Tabela grande | 2,48 → 2,53 | 0,74 → 0,74 | 291.804 → 13.415 | 4 | 1 → 2 |

Só a tela de filtros perdia quadros de forma clara, e o pior buraco dela foi de 83 para 33 ms. Nas outras, 0 a 2 por rodada nas duas versões, sempre de 33 ms: a diferença não se separa do acaso. Nos buracos vistos um a um, o
nosso quadro começou no prazo e custou 1 ms, e `nextDrawable` esperou de 17 a 34 ms por uma superfície (o Metal já usa as três que permite); por que o sistema demora a devolvê-la não foi provado. Com o Mac ocupado por
compilações isso cresce nas duas: na lista, 5 rodadas em 30 com perda antes e 12 em 30 depois, uma delas de 34 quadros enquanto outra suíte usava a GPU. A coleta, que entrava na rolagem com até 9 ms, fica abaixo de 0,2 ms.

## 8. Provas

`screen.test.ts` (gesto, arremesso, encaixe), `lists.test.ts` (linhas e trabalho por passo), `list-heights.test.ts`, `packages/ts-native-ui-engine/tools/list-cost.tsx` (tempo e memória por quadro, compilado e sem janela), `culling.test.ts` (nós visitados com 300 e 6.000 linhas, e a
página igual à de uma janela sem corte), `quad-kept.native.test.ts` (filtros feitos de novo por quadro, e a imagem igual à de um quadro feito do zero), `scroll-bars.test.ts` (mouse na barra), `scroll-by-app.test.ts` (`scrollTo`), `routes.test.ts` (páginas), as fixtures
`ts_native_ui_*scroll*` e as páginas Scroll Lab, List Lab e Touch Lab do exemplo, pelo conferidor de tela alterada.
