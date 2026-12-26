# TS Native UI: texto e fontes

Visão geral em [TS_NATIVE_UI_API_FLOW.md](TS_NATIVE_UI_API_FLOW.md). Contrato principal: **a medida do layout e o desenho saem da mesma tabela de
avanços** (`measure == render`). Mudança que quebre isso exige decisão registrada aqui.

## 1. O caminho de um texto

```text
"Pedido 42" ─► compose/writeText ─► measureText (text.ts)        uma vez por conteúdo e fonte, em unidades da fonte
            ─► layout            ─► textLength × font-size         linhas = soma de pedaços; nenhum caractere é relido
            ─► paint             ─► um quad por glifo (ink.ts)      a caneta anda pelos mesmos avanços
            ─► quad-renderer     ─► copia da fonte para a folha só o glifo que ainda não está lá
```

- **Registro** (`TEXT`, 32 B): largura total, palavra mais larga, quantos pedaços, letras. **Pedaço** (`PIECE`, 16 B): trecho entre dois lugares onde a
  linha pode quebrar, com a largura do espaço que o segue. Quebrar linha é somar pedaços.
- Mudar `font-size`, largura ou alinhamento não mede de novo: a medida está em unidades da fonte. Mudar de fonte, `text-transform` ou
  `white-space` mede.
- Quebra depois de espaço, de `-` e `?` seguidos de letra, e nos `\n` quando `white-space` os mantém. Em `pre-wrap` cada espaço conta na largura do
  pedaço, e os do fim da linha nunca a fazem passar do limite.
- `word-break: break-all` e `overflow-wrap` são outro jeito de cortar os pedaços: um por letra. Com `overflow-wrap` o corte dentro da palavra é marcado
  `GLUED` e só vale numa linha que não tem outro lugar para terminar. A largura mínima é a da palavra (`break-word`) ou a da letra (`anywhere`,
  `break-all`). Texto sem essas propriedades não paga nada: tem os mesmos pedaços de antes.
- A largura é arredondada para cima em 1/64 px, como o Chrome. O encaixe em pixel inteiro é só na pintura.

## 2. Fontes embutidas

`text/faces.ts`; medidas e contornos em `text/generated/bundled-font-metrics.ts` (52 KB as duas), que `scripts/generate/gen-font-metrics.ts` escreve a partir
dos TTFs de `ts-native-ui-app/fonts`. `font-bake/bake.test.ts` falha se um mudar sem o outro.

| Id | Fonte |
| ---: | --- |
| 0 | Roboto regular: a padrão, e a de qualquer família desconhecida |
| 1 | Roboto Bold: a padrão com peso a partir de 600 |
| 2 em diante | Fontes do app, na ordem em que foram declaradas |

- **Nenhuma imagem de letra vai no programa.** Vai o contorno, em texto (`font-bake/outlines.ts` escreve, `box-tree/outlines.ts` lê): cerca de 20 KB por fonte.
  A letra é desenhada pela área exata que cobre de cada pixel, no tamanho em **px da tela** que ela tem ali, uma vez, e fica na folha. Vale para qualquer
  tamanho e densidade: não há tamanho em que o texto saia borrado.
- **RUN** (`inkRun`, em `ink.ts`): uma fonte, num tamanho, numa ampliação, com um desfoque. Cada letra dela tem quatro **INK**, um por parte de px: a letra que
  começa entre dois pixels é outro desenho, a 1/4 de px até 24 px, a 1/2 até 96, e no px inteiro acima disso. Na vertical a linha de base cai sempre num px inteiro.
  Por isso o quad de uma letra começa num px e a GPU copia texel por texel.
- Transform: uma translação parada encaixa como o texto comum. Escala redesenha a letra a cada quarto do caminho até o dobro (ao encolher, a cada metade), e a GPU
  estica o que falta. Um texto que cresce numa animação custa alguns desenhos no caminho, não um por quadro.
- Custo, compilado em O2 num M1: 0,5 ms para ler os contornos de uma fonte, quando a primeira letra dela é pintada; 4 µs para desenhar uma letra de 16 px, 11 µs a 42 px e
  46 µs a 128 px. A tela de abertura paga 1 a 1,5 ms, uma vez.
- A GPU vê uma **folha** única, 1024×512, com os desenhos em uso, de qualquer fonte (`sheet-texels.ts` dá os texels de cada um). O emoji tem a sua, em cor (§4).
- Folha cheia recomeça (`renewSheet`, `sheetTurn`): o que saiu da tela sai dela, e o que está na tela é desenhado de novo. Só dobra de altura, até 4096, quando uma página sozinha
  toma mais da metade. **Cada recomeço tem texturas novas e vazias**: a amostra de um glifo que anda ou gira lê o vão de 1 texel ao redor dele, e tinta da folha anterior ali
  vira linha na borda da letra (KNOWN_ISSUES §434).
- Não há negrito nem itálico sintético. `monospace` desenha a fonte padrão.

## 3. Medidas de CSS

- `font-size` é o em. `line-height: normal` = `round(subida) + round(descida) + round(folga)`, cada uma na fonte e no tamanho do elemento: Roboto 16 px
  dá 21 px, como no Chrome com o mesmo arquivo.
- Linha de base = `round(subida) + floor((altura da linha − tinta) / 2)`.
- `line-height` com número é herdado como número; com medida, como px.
- `letter-spacing` conta depois de cada letra, a última inclusive.
- `font-variant-numeric: tabular-nums` troca os algarismos pelos de largura igual (`tnum`) das fontes do app. Roboto já os tem assim; fonte sem
  `tnum` fica como está.
- `text-shadow`: cada sombra é o texto inteiro outra vez, atrás, da última para a primeira. Desfocada, ela é outro RUN, e o glifo é desfocado uma vez,
  ao entrar na folha (`soften.ts`), com menos texels quanto mais desfocado; depois custa o mesmo que uma letra. Herda. A transição entre duas
  sombras troca de uma vez, sem quadros intermediários.
- Kerning por classes de glifo (ASCII 32 a 126), com ou sem `letter-spacing`. Não há ligaduras.

## 4. Caracteres

Cada fonte tem 244 pontos: ASCII, Latin-1, π Δ √ • ✓ ™ € −, travessões, aspas curvas, reticências, † ‡ ‰ ‹ › ⁄, setas, ≈ ≠ ≤ ≥, ■ ▲ ▼ e os símbolos
⌘ ⌥ ⇧ ⌃ ⏎ ⌫ ✕ ⋮ ⋯ ★ ☆ ● ○ ▶ ◀ ☰ ♥ ∞, quando o arquivo os traz. Os dois Roboto trazem todos: os que faltavam são desenhos da DejaVu Sans, postos no próprio
arquivo por `scripts/generate/add-symbols-to-roboto.py` (licença em `fonts/LICENSE-DejaVu.txt`), e o Chrome da comparação lê o mesmo arquivo. Ponto novo:
`FONT_EXTRA_POINTS`, o programa acima e `scripts/generate/gen-font-metrics.ts`.

**Letra que a fonte não tem** (avanço -1 na tabela de medida) sai do Roboto, regular ou bold pelo peso (`spareFace`, em `faces.ts`): o avanço dele na medida,
o contorno dele no desenho (`outlineOf`, em `ink.ts`), sem kerning com as vizinhas. Vale para as fontes do app e não põe nada no
pacote. Como no Chrome, com `line-height: normal` a linha que tem uma dessas letras abre espaço para as duas fontes (`lentLine`); as outras linhas do mesmo
texto, não. Da fonte do app, só o ASCII ausente ainda é copiado para dentro dela na compilação.

**O que o laço pergunta por letra.** A partir do índice 128, a palavra de `glyphTable` fica abaixo de zero (`NOT_OWN`) quando a letra é emprestada do Roboto ou não existe
em fonte nenhuma; só aí `scanText` e `paintGlyphs` olham `lentTable`. Letra que a fonte tem não paga pela existência do empréstimo. A palavra de um ASCII nunca leva o bit: os
laços a leem como está, e a linha de kerning sairia errada (um caractere de controle vale o `?`). Teste: `system-letters.test.ts`.

**Letra que nem o Roboto tem** (latim estendido, cirílico, grego, chinês, japonês, coreano, emoji) vem do sistema, quando o host diz como
(`setSystemLetters`, em `box-tree/system-letters.ts`, antes do primeiro texto). Letra aqui é o que o leitor vê como uma: `text/letters.ts` junta acentos,
variações e sequências de emoji, igual para o campo de texto, a medida e o desenho.

- O sistema mede e desenha cada letra **uma vez**, a 36 px, num quadro de 160×96; o desenho aparado fica em `systemMasks` e entra na folha dos glifos,
  e a GPU o estica para o tamanho do texto: só estas letras ainda perdem nitidez quando grandes (KNOWN_ISSUES §432). Depois disso a letra é um número (`systemLetter`).
- **Emoji** (`draw` devolve 2): o quadro vem em RGBA com a cor já multiplicada pelo alfa, vai para `systemColors` e entra numa segunda folha,
  1024×256, que cresce até 4096 e só existe depois do primeiro emoji (`colorHeight`). O quad é `Q_EMOJI`: da cor do texto ele só usa o alfa. A sombra é
  a silhueta dele, em `systemMasks`, na cor da sombra. Filtro de cor numa caixa com emoji passa pela textura do
  filtro, porque não há cor de quad para trocar. `markColors` marca os quads depois do laço, que não tem registrador sobrando.
- `scanText` e `paintGlyphs` não perguntam nada: `askLetters` responde antes, em `loanTable`, só para o texto que tem uma dessas letras. Um texto
  coberto pelas fontes nunca chega lá. Uma chamada dentro desses laços tira os dois da pista numérica e os deixa 15 vezes mais caros em O2: medir
  compilado (`NTSC_NUM_LANE_STATS=1`) antes de mexer.
- Entre essas letras a linha pode terminar onde a UAX #14 deixa entre ideogramas (`partsBetween`).
- macOS: `ts-native-ui-macos/src/system-letters.ts`, pelo CoreText, ligado em `ntui_host_start`. As fontes do sistema só são abertas na primeira letra
  dessas.
- Android: `ts-native-ui-android/src/system-letters.ts`, pelo `Paint` e `Canvas` do Java, ligado em `nativeInit`, na thread que desenha. A letra sai
  num bitmap RGBA em magenta: se algum texel não é magenta, ela tem cor própria. Emoji é o Noto do aparelho.
- Windows ainda não tem quem responda: lá essas letras continuam `?`.
- O que o sistema não tem, e o que precisa das vizinhas para tomar forma (árabe, hebraico, escritas da Índia), continua `?`
  ([KNOWN_ISSUES.md](KNOWN_ISSUES.md) §432).

O texto é guardado em UTF-8, e `length`, `charCodeAt` e `slice` contam unidades UTF-16, no programa compilado como no Bun. Código do motor que anda por
texto letra a letra usa `byteAt`/`byteLength` ou `for...of`: não passa pela conta de unidades e lê a letra inteira.

## 5. Fonte do app (`@font-face`)

```css
@font-face { font-family: "Montserrat"; src: url("assets/fonts/Montserrat-Regular.ttf"); font-weight: 400; }
```

1. Na compilação, `app-font-module.ts` (`ts-native-ui-app`) lê o TTF, e `font-bake/` extrai avanços, kerning e o contorno de cada
   letra. Cerca de 20 KB por peso, dentro do programa.
2. Ao abrir, `__ntui_ready` (escrita por `program.ts`) registra primeiro os dados de cada fonte, depois as faces que os usam, antes do primeiro
   texto ser medido: não há troca de fonte na tela.
3. Os contornos são lidos uma vez, no quadro em que a fonte aparece, e cada letra é desenhada na primeira vez em que é pintada num tamanho (§2).

Limites: só TTF local, sem fonte variável, sem rede. Peso que não foi declarado usa o mais próximo, pela regra do CSS.

## 6. Provas

`fonts.test.ts` (a nitidez, de 14 px a 200 px e em densidades 1, 2 e 3), `font-bake/outlines.test.ts` (o desenho do motor contra outro), `paint.test.ts`, `system-letters.test.ts` (com um sistema de mentira), as fixtures `ts_native_ui_system_letters` e `ts_native_ui_macos_system_letters` (o CoreText, só compilada), `ts-native-ui-android/src/system-letters.native.test.ts` (as mesmas conferências num aparelho do `adb`, pelo `run-on-art.ts`), `ts-native-ui-gpu/src/quad-emoji.native.test.ts` (Metal e Vulkan contra `raster.ts`), `font-bake/*.test.ts`, `ts-native-ui-app/src/program.test.ts` (o app compilado registra a fonte; a cena registra a sua), as fixtures `ts_native_ui_scene_text_*` e `ts_native_ui_web_app_font_face_scene`, e o texto de toda
tela de exemplo contra o Chrome (`bun run test:ui-chrome`).
