# TS Native UI: imagens e SVG

Visão geral em [TS_NATIVE_UI_API_FLOW.md](TS_NATIVE_UI_API_FLOW.md). O estado de tudo está em `box-tree/pictures.ts`; quem decide o que pedir e
quando é `quad-pictures.ts`; quem lê arquivo é a superfície de cada sistema (`quad-surface*.ts`).

## 1. Do atributo ao pixel

```text
<img src srcset> ou <picture> ─► compose: escolhe o arquivo pela densidade ─► filePicture ─► número da imagem, em wantedPictures
QuadWindow.frame, depois do layout:
PictureReader.look (`quad-pictures.ts`), a cada quadro com imagem pendente:
  do app      a que ocupa lugar na página ─► openPicture: o TAMANHO vem na hora ─► layout já com o lugar certo
                                                          a decodificação segue em outra thread
  da rede     só a que foi PINTADA ─► fetch (`far-pictures.ts`), seis por vez, a pintada por último primeiro ─► openPicture com os bytes
  olha a cada 4 ms ─► pronta ─► textura ─► onLoad; falhou ─► alt no lugar ─► onError
<svg> ou arquivo .svg ─► documento lido uma vez ─► marcas no tamanho em que aparece (coverOf) ─► quads, com as máscaras na folha dos glifos
```

A thread que decodifica também lê o alfa e diz se algo aparece através da imagem (`box-tree/solid.ts`): a que não deixa ver nada é pintada sem mistura.
Na linha da tela ficam só a cópia em bloco do arquivo (`mem.bytes`), o cabeçalho e o envio da textura.

Sem mudança de lugar quando a imagem chega: o tamanho do arquivo é lido antes de decodificar. Da rede isso só vale se a caixa tem tamanho no CSS,
como na web.

**Da rede** (KNOWN_ISSUES §563):
- Pintar marca a imagem como vista (`seePicture`). Numa lista de mil linhas são baixadas as fotos das linhas que passaram pela tela.
- É decodificada no tamanho em que aparece (`sideFor`: potência de dois a partir de 64 px), não no do arquivo. Se depois aparece maior, é pedida de
  novo e a textura antiga fica até a nova chegar.
- Sem resposta, 408, 429 e 5xx são tentados de novo depois de 2 s, dobrando até 60 s; o `alt` sai quando ela chega. Outro 4xx ou arquivo que não é
  imagem é final. O motivo do `onError` nunca leva o endereço, que pode ter uma chave.
- O código que baixa só entra no programa de um app que pode mostrar uma (`showsFarPictures`, `ts-native-ui-app/src/app-sources.ts`).

**Fora da tela** (KNOWN_ISSUES §574). Cada pintura marca as fotos que usou. No descanso (`QuadWindow.rest`), `PictureReader.leave` devolve a textura das
que a última pintura não mostrou, da que saiu há mais tempo para a mais nova:
- do app: depois de 30 s fora, enquanto as de fora somam mais de 4 MB. Um ícone fica; uma foto de tela inteira sai;
- da rede: só o que passa de 32 MB, porque para voltar ela é baixada de novo.

Quando volta à tela é lida outra vez, no mesmo lugar, e o app não ouve outro `onLoad`. Por uns instantes o lugar fica vazio, como na primeira vez. Se
não chega, segue o caminho de qualquer uma que falhou: `alt` e nova tentativa.

## 2. Escolha do arquivo

- `srcset` com `x` ou `w`: o menor candidato com densidade maior ou igual à da tela; se nenhum alcança, o maior. O tamanho natural é o do arquivo
  dividido pela densidade escolhida.
- `<picture>`: a primeira `<source>` cujo `type` é png, jpeg, webp, gif ou svg e cujo `media` casa. `media` aceita `min-width`, `max-width` e `and`.
- Origem (`image-policy.ts`): arquivo do app e `https:` permitidos; `data:` até 4 MiB (SVG em texto ou base64, os outros só em base64); `http:` só em desenvolvimento; `file:` só em pastas declaradas,
  nunca com `..`. Recusa vira `onError` com o motivo.
- Tamanho: mais de 64 megapixels é recusado antes de decodificar. Da rede, mais de 32 MiB também é recusado.

## 3. Caixa

`<img>` é em linha, como na web. Com só um lado dado, o outro segue a proporção do arquivo. Sem nenhum e sem arquivo, vale zero, a não ser que
`alt` tenha texto. `object-fit` e `object-position` recortam a imagem, não mudam a caixa.

**Fundo** (`box-tree/backgrounds.ts`, `parse-background.ts`): `background` aceita várias camadas, cada uma cor, gradiente ou `url()` de arquivo do app, com
`position`, `size`, `repeat`, `origin` e `clip`. A figura de um fundo passa pelo mesmo caminho da de um `<img>`, sem ocupar lugar no layout. Uma camada
repetida vira um quad por ladrilho visível. Fora: `background-clip: text` e `background-attachment: fixed`; um gradiente simples sobre a caixa toda é
pintado só até a borda, não debaixo dela.

## 4. SVG

- `<svg>` no JSX é uma caixa só; o que há dentro é o desenho. Dois desenhos iguais são o mesmo documento (`svg-registry.ts`).
  Os atributos valem com o nome do SVG (`stroke-width`) ou do React (`strokeWidth`); `width`/`height` em número valem como CSS, abaixo da folha.
- Arquivos `.svg` citados no código são embutidos na compilação (`svg-asset-module.ts`).
- **Marcas, não textura** (`svg-marks.ts`, a ideia é a das "sparse strips"). Cada forma vira retângulos cheios, sem pixel nenhum guardado, e
  máscaras de 1 byte só onde a borda corta o pixel. O custo segue o comprimento dos contornos, não a área: um mapa de 1404×1014 guarda 0,35 MB de
  máscara em vez de 5,7 MB de textura, e não há envio de textura. As máscaras vão para a folha dos glifos, que cresce até `SHEET_MOST`.
- A cor fica na marca. `currentColor` é uma marca que pega a cor do texto na hora de pintar: trocar de cor não rasteriza.
- `opacity` de um grupo abre e fecha marcas de grupo, pintadas como a `opacity` de uma caixa.
- Na pintura (`paintDrawing`) a marca fora do recorte não vira quad.
- **Vira textura** (`flatOf`) só o desenho girado ou escalado por `transform` com mais de 64 px de lado, porque as marcas se separariam nas emendas,
  e o que não cabe nas tabelas. O lado maior dessa textura é limitado a 2048 px.
- São guardados até 16 tamanhos de cada desenho. A rolagem anda em pixels inteiros da tela, então rolar não cria tamanho novo.
- `svg-table.ts` põe os contornos em memória bruta. `svg-raster.ts` faz de cada traço um contorno só, um lado e a volta, e preenche com cobertura
  exata na horizontal e 16 linhas por pixel. Linhas iguais seguidas viram uma marca.
- `stroke-dasharray`, `stroke-dashoffset` e `pathLength`: `svgDash` corta o contorno em linhas abertas antes do traço. Sem isso o custo não muda.

## 5. Quem decodifica

| Sistema | Tamanho | Decodificação |
| --- | --- | --- |
| Android | cabeçalho, `AImageDecoder` (API 30 ou maior; antes disso não há imagem), `quad-picture-file.android.ts` | thread nativa |
| macOS, iOS | ImageIO, do arquivo ou do que foi baixado (`ts-native-ui-macos/src/pictures.ts`) | `picture-thread.ts` |
| Windows | WIC, `quad-picture-file.windows.ts` | thread de `quad-picture-thread.windows.ts` |

No Windows a primeira foto de cada formato carrega quem lê aquele formato (medido num PC: de 40 a 350 ms). Por isso o que foi baixado é aberto
por uma thread: o `open` devolve um arquivo sem tamanho, e o `state` diz `2`, uma vez, quando o tamanho chega. Até lá a página espera como
espera o download. O arquivo do app continua a ter o tamanho na hora, para a página não se mexer.

Os três leem o arquivo do app e o que foi baixado, já no tamanho que a tela pede, e na posição que o EXIF da foto diz.

No Android as funções do `AImageDecoder` são procuradas por nome, porque o app também abre em versões sem elas. Essa busca só enxerga as
bibliotecas às quais a do app está ligada: `jnigraphics` fica em `target_link_libraries` do host. Sem ela nenhuma imagem de arquivo aparece.

O resultado é rgba de 8 bits, cor não multiplicada pela transparência, numa memória liberada assim que a textura existe. Ao diminuir uma
imagem com transparência a conta é feita com a cor multiplicada, e desfeita depois: senão apareceria a cor do que não se vê.

## 6. Provas

`quad-pictures.test.ts` (quais, quantas, de que tamanho, de novo) e `far-pictures.test.ts` (respostas de um servidor local), sem janela. O leitor de
cada sistema lê os mesmos arquivos (`tools/picture-cases.ts`): `quad-picture-file.native.test.ts` no Android e `scripts/windows/pictures-prove.ts` num PC. Fixtures `ts_native_ui_image_*` (escolha, política, caixa, eventos), `ts-native-ui-app/src/program.test.ts` (ligação do host Android e registro dos SVG), `svg/*.test.ts`, `box-tree/drawings.test.ts`, e as páginas de imagem do exemplo contra o Chrome. Na cena,
`fixture.image` é um arquivo que chega e `fixture.brokenImage`, um que falha; `src` não declarado fica pendente.
