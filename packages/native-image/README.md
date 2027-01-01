# native-image

PNG e JPEG de bytes para RGBA e de volta, redimensionar e recortar. TypeScript puro, sem dependência. `encodeJpeg` usa `native:mem`: só roda no programa
compilado (no Bun, com o preload dos testes do repositório).

```ts
import { decodeImage, encodeJpeg, resize } from "@meedwire/native-image";

const photo = decodeImage(readFileSync("foto.jpg"));
const small = resize(photo, photo.width >> 2, photo.height >> 2);
writeFileSync("pequena.jpg", encodeJpeg(small, 85));
```

`Image` é `{ width, height, pixels }`, com `pixels` em RGBA de 8 bits, linha a linha a partir do topo, alfa não premultiplicado.

| Função | O que faz |
| --- | --- |
| `decodeImage(bytes, { maxPixels?, applyOrientation? })` | PNG ou JPEG para `Image` |
| `encodePng(image)` | RGB quando tudo é opaco, RGBA senão; 8 bits, sem interlace |
| `encodeJpeg(image, quality = 85, { subsample? })` | baseline, `quality` de 1 a 100; cor em 4:2:0 abaixo de 90, a não ser que `subsample` diga outra coisa |
| `resize(image, width, height)` | por eixo: média de área ao reduzir, bilinear ao ampliar, com a cor pesada pelo alfa |
| `crop(image, x, y, width, height)` | o retângulo tem de estar dentro da imagem |

## O que é lido

- **PNG:** todos os tipos de cor, 1, 2, 4, 8 e 16 bits, Adam7, PLTE e tRNS. De 16 para 8 bits fica o byte alto. Gama e perfil de cor não são aplicados:
  os valores saem como estão guardados. O CRC dos blocos obrigatórios e do tRNS é conferido; o Adler-32 do zlib não.
- **JPEG:** Huffman de 8 bits, baseline, sequencial estendido e progressivo; cinza, YCbCr e RGB; fatores de amostragem que dividam o maior (4:4:4, 4:2:2,
  4:2:0, 4:4:0, 4:1:1); restart markers. Os pixels são os do `djpeg` (mesma IDCT inteira, mesmo filtro de ampliação da cor, mesma conversão).
- **Orientação EXIF é aplicada**, como o navegador faz: uma foto de celular sai em pé, e de 5 a 8 a largura e a altura trocam. `applyOrientation: false`
  devolve os pixels como estão no arquivo.
- Recusados com erro: aritmético, sem perdas, 12 bits, CMYK; e WebP, GIF, HEIC.

Entrada inválida ou cortada lança `Error` com mensagem que começa em `native-image:`. Um JPEG sem o marcador de fim conta como cortado. `maxPixels`
(padrão 2^26, 64 megapixels) é conferido no cabeçalho, antes de alocar.

`encodeJpeg` não tem alfa: a imagem é posta sobre branco. Os codificadores não escrevem metadados (EXIF, perfil).

## Desempenho

É muito mais lento que libjpeg-turbo ou ImageIO: segundos, não décimos de segundo, para 12 megapixels (`benchmarks/native-image/`,
`KNOWN_ISSUES.md` §560). Tudo roda na thread que chama; numa interface, use `background` de `native:threads`.
Um `Uint8Array` não atravessa threads: leve o arquivo em base64 (ou numa lista) e devolva o resultado já pequeno.

```ts
const base64 = picked.base64();
const thumb = await background(() => Array.from(encodePng(resize(decodeImage(Buffer.from(base64, "base64")), 256, 256))));
```
