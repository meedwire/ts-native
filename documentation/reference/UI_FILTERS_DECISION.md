# `filter` e `backdrop-filter`: como o motor desfoca

Decisão de 24/12/2026. O contrato (o que o CSS aceita) está em `TS_NATIVE_UI_API_FLOW.md`; aqui está por que é assim.

## O que se comparou

| Caminho | Quem usa | A favor | Contra |
|---|---|---|---|
| Gaussiana separável no tamanho inteiro, com amostragem linear | Skia até sigma 4 | exata | lê a área inteira duas vezes, com 3 sigma de cada lado |
| **Reduzir, gaussiana separável no pequeno, ampliar** | Skia acima de sigma 4 ([SkBlurEngine.h](https://skia.googlesource.com/skia/+/chrome/m140/src/core/SkBlurEngine.h)), Impeller ([gaussian_blur_filter_contents.cc](https://api.flutter.dev/impeller/gaussian__blur__filter__contents_8cc_source.html)) | é a curva do Chrome, vale para qualquer raio e anima sem salto | a redução precisa entrar na conta do sigma |
| Dual Kawase | ARM, SIGGRAPH 2015 ([slides](https://community.arm.com/cfs-file/__key/communityserver-blogs-components-weblogfiles/00-00-00-20-66/siggraph2015_2D00_mmg_2D00_marius_2D00_slides.pdf)), KWin | poucas leituras por pixel | não é gaussiana, o raio anda por número de voltas (salta ao animar) e escreve em mais texturas |

## O que se mediu

`packages/ts-native-ui-gpu/tools/blur-cost.ts`, Mac (Metal), tempo da GPU por desfoque, melhor de 5 rodadas de 100:

| Área (px do aparelho) | sigma | tamanho inteiro | reduzida | Dual Kawase | copiar a área |
|---|---|---|---|---|---|
| 1080×2400 | 4 | 1410 us | — | 450 us | 370 us |
| 1080×2400 | 12 | 1670 us (cortada em 5 sigma) | 540 us (por 4) | 630 us | |
| 1080×2400 | 32 | — | 340 us (por 8) | 740 us | |
| 1080×2400 | 55 | — | 320 us (por 16) | 740 us | |
| 1080×250 | 12 | 190 us (cortada) | 190 us | 330 us | 70 us |
| 1080×250 | 55 | — | 260 us | 590 us | |

Erro contra a gaussiana exata, pior caso de uma borda e de uma linha de 4 px, em níveis de 255: 0,6 a 2,2 com o sigma do pequeno entre 2 e 4, e 8 a 10 com
ele em 1. A redução e a ampliação já desfocam: o sigma do pequeno é `sqrt(sigma² - (s² - 1)/12 - s²/6) / s`. Sem essa correção o erro dobra.

## O que se decidiu

1. **Gaussiana reduzida.** `s` é a maior potência de 2 que deixa o sigma do pequeno em 2 ou mais (1 abaixo de sigma 4). No máximo 13 leituras por pixel do pequeno.
2. **Só a região.** Cada desfoque pinta os seus quads numa textura do tamanho da caixa recortada, e não numa do tamanho da tela. O grupo de `filter` leva 3 sigma de folga;
   o de `backdrop-filter` não leva nenhuma, porque o fundo é espelhado na borda da caixa
   ([decisão do CSSWG, 2023](https://lists.w3.org/Archives/Public/public-fxtf-archive/2023Nov/0001.html); [Chromium](https://chromium.googlesource.com/chromium/src/+/12b0b01e6e8336d3646ad3ab7ba9aec8699fab93)).
3. **O passe da tela não se quebra.** Ler o que já está pintado obriga uma GPU por blocos (a do Redmi) a guardar a tela na memória e a trazê-la de volta, e a superfície não pode ser
   lida. Em vez disso os quads de trás são pintados outra vez, só na região, antes do passe da tela. Uma barra paga a área da barra: copiar a tela inteira custou 5 vezes copiar a barra.
4. **Funções de cor em uma matriz.** A cor multiplicada pelo alfa passa por ela de forma linear; enquanto nenhum valor sai de 0 a 1 a matriz vale antes ou depois de compor. Nesse caso, e quando
   o grupo tem uma cor só, ela é aplicada nos quads pelo processador, sem camada. Onde uma função corta o valor, começa outra matriz.
5. **Nada disso existe sem filtro.** O programa da GPU dos filtros é outro módulo, criado no primeiro quadro que tem um. As texturas voltam no primeiro quadro sem filtro; com
   filtro na tela, as que ficam 30 quadros sem uso.
6. **O que não mudou não se refaz, também quando anda.** O conteúdo de cada região tem uma soma de 64 bits, com as posições contadas do canto da região; uma região do quadro anterior com a mesma
   soma cede a figura, esteja onde estiver na tela e na ordem das regiões. Ao rolar, só se refaz o que entra, o que a borda corta e o `backdrop-filter` com algo passando por baixo.
   Um recorte ou um fundo liso que cobre a região inteira conta como se acabasse logo depois dela: para onde vai o resto não muda o que se vê.

## O que se mediu depois de pronto

**Página sem filtro**: a mesma página de 1080×2400 rolando, código de antes contra o de agora, 3 rodadas alternadas de 4000 quadros no Mac. Mesmos desenhos (36 e 39), mesmo 1 passe; melhor
quadro 0,937 ms nos dois, melhor CPU 0,127 e 0,128 ms. O binário do app de pedidos para macOS (O2) foi de 20.464.240 para 20.821.872 bytes: 1,7% a mais, que é o código dos filtros e vai junto
mesmo em app que não os usa.

**Com filtro**: `packages/ts-native-ui-gpu/tools/filter-cost.tsx`, a lista rolando por baixo, tempo até a GPU terminar, em ms (cada quadro espera o anterior, então há a ida e volta junto):

| Cena (1080×2400, 2,75 px por ponto) | Mac, Metal | NVIDIA, D3D12 | Intel, D3D12 |
|---|---|---|---|
| sem nada por cima | 1,3 a 2,7 | 1,9 | 3,9 |
| folha de meia tela, sem desfoque | 1,4 a 2,0 | 2,3 | 4,4 |
| a mesma com `blur(20px)` | 3,0 a 3,9 | 4,8 | 9,2 |
| a mesma com `blur(60px) saturate(1.8)` | 3,2 a 3,9 | 5,3 | 8,7 |
| barra de 64 px com `blur(12px)` | 2,2 a 2,7 | 3,5 | 5,3 |

Parado, o desfoque não é refeito: 1 passe, como sem filtro. As 8 telas de `fixtures/screens/css-filters` e o véu do app de pedidos saem iguais no Metal e no D3D12 (Intel, NVIDIA e o adaptador por software): no
máximo 5 níveis de 255 de diferença.

**Falta o Redmi.** O aparelho não estava no `adb`; Vulkan foi conferido só até o SPIR-V. A medida está pronta para rodar, sem instalar nada:
`bun --preload ./scripts/dev/bun-engine-preload.ts scripts/filter-cost.ts <serial>`. A meta de 60 fps ali é 16,6 ms na linha "half sheet, blur(20px)".

## Limites

- `url()` (filtro de SVG) fica de fora: a declaração inteira é ignorada, como a de um valor inválido.
- Por quadro: 64 regiões, a soma das áreas até 8 telas, 8192 px de lado. O que passa disso aparece sem o filtro. Por lista, 8 passos, contando
  como um só as funções de cor seguidas; os seguintes não têm efeito.
- Um componente do sistema (`nativeView`) não é desfocado: ele não está nos quads.
