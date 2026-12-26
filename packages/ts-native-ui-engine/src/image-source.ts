import "native:string";

function ntuiImageIsSpace(code: number): boolean {
  return code <= 32;
}

function ntuiImageParsePositive(text: string): number {
  let index = 0;
  let value = 0;
  let seen = false;
  let fraction = 0;
  let scale = 0;
  while (index < text.length) {
    const code = text.charCodeAt(index);
    if (code < 48 || code > 57) break;
    value = value * 10 + (code - 48);
    seen = true;
    index += 1;
  }
  if (index < text.length && text.charAt(index) === ".") {
    index += 1;
    scale = 1;
    while (index < text.length) {
      const code = text.charCodeAt(index);
      if (code < 48 || code > 57) break;
      fraction = fraction * 10 + (code - 48);
      scale = scale * 10;
      seen = true;
      index += 1;
    }
  }
  if (!seen) return 0;
  return scale > 0 ? value + fraction / scale : value;
}

/**
 * Escolhe a url de um `srcset`. `displayWidth` so importa para descritores `w`;
 * com descritores `x` (ou sem descritor) ele e ignorado, como manda o HTML.
 *
 * Regra de desempate: o MENOR candidato com densidade >= a da tela. Se nenhum
 * alcanca, o de maior densidade. Escolher o maior "por seguranca" torraria
 * memoria de GPU em telas 1x.
 */
// Densidade do candidato que a ULTIMA chamada de `ntuiImageSelectFromSrcset` escolheu (1 sem descritor): a dimensao intrinseca
// em px CSS e a do arquivo dividida por ela. Lida logo apos a selecao, no mesmo passo do render.
let ntuiImageLastSelectedDensity = 1;

export function ntuiImageSelectedDensity(): number {
  return ntuiImageLastSelectedDensity;
}

export function ntuiImageSelectFromSrcset(
  srcset: string,
  devicePixelRatio: number,
  displayWidth: number,
): string {
  let bestUrl = "";
  let bestDensity = 0;
  let fallbackUrl = "";
  let fallbackDensity = 0;
  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;

  let index = 0;
  while (index < srcset.length) {
    while (index < srcset.length && (ntuiImageIsSpace(srcset.charCodeAt(index)) || srcset.charAt(index) === ",")) index += 1;
    const urlStart = index;
    while (index < srcset.length && !ntuiImageIsSpace(srcset.charCodeAt(index)) && srcset.charAt(index) !== ",") index += 1;
    const url = srcset.slice(urlStart, index);
    if (url.length === 0) {
      index += 1;
      continue;
    }
    while (index < srcset.length && ntuiImageIsSpace(srcset.charCodeAt(index))) index += 1;
    const descriptorStart = index;
    while (index < srcset.length && srcset.charAt(index) !== ",") index += 1;
    let descriptor = srcset.slice(descriptorStart, index);
    let descriptorEnd = descriptor.length;
    while (descriptorEnd > 0 && ntuiImageIsSpace(descriptor.charCodeAt(descriptorEnd - 1))) descriptorEnd -= 1;
    descriptor = descriptor.slice(0, descriptorEnd);

    let density = 1;
    if (descriptor.length > 1) {
      const unit = descriptor.charAt(descriptor.length - 1);
      const amount = ntuiImageParsePositive(descriptor.slice(0, descriptor.length - 1));
      if (unit === "x" && amount > 0) density = amount;
      else if (unit === "w" && amount > 0) density = displayWidth > 0 ? amount / displayWidth : 1;
    }

    if (density > fallbackDensity) {
      fallbackDensity = density;
      fallbackUrl = url;
    }
    if (density >= dpr && (bestDensity === 0 || density < bestDensity)) {
      bestDensity = density;
      bestUrl = url;
    }
  }

  if (bestUrl.length > 0) {
    ntuiImageLastSelectedDensity = bestDensity;
    return bestUrl;
  }
  ntuiImageLastSelectedDensity = fallbackDensity > 0 ? fallbackDensity : 1;
  return fallbackUrl;
}

/**
 * `media` de um `<source>`. Suporta o subconjunto que decide layout de imagem:
 * `(min-width: Npx)`, `(max-width: Npx)` e a combinacao por `and`. Media query
 * que este subconjunto nao entende e tratada como NAO CASADA — silenciosamente
 * casar tudo faria a primeira `<source>` vencer sempre.
 */
export function ntuiImageMediaMatches(media: string, viewportWidth: number): boolean {
  if (media.length === 0) return true;
  let index = 0;
  let matched = true;
  let sawCondition = false;
  while (index < media.length) {
    const open = media.indexOf("(", index);
    if (open < 0) break;
    const close = media.indexOf(")", open + 1);
    if (close < 0) return false;
    const condition = media.slice(open + 1, close);
    const colon = condition.indexOf(":");
    if (colon < 0) return false;
    let feature = condition.slice(0, colon);
    let featureEnd = feature.length;
    while (featureEnd > 0 && ntuiImageIsSpace(feature.charCodeAt(featureEnd - 1))) featureEnd -= 1;
    feature = feature.slice(0, featureEnd);
    let rawValue = condition.slice(colon + 1);
    let valueStart = 0;
    while (valueStart < rawValue.length && ntuiImageIsSpace(rawValue.charCodeAt(valueStart))) valueStart += 1;
    rawValue = rawValue.slice(valueStart);
    if (rawValue.length > 2 && rawValue.slice(rawValue.length - 2, rawValue.length) === "px") {
      rawValue = rawValue.slice(0, rawValue.length - 2);
    }
    const amount = ntuiImageParsePositive(rawValue);
    sawCondition = true;
    if (feature === "min-width") {
      if (viewportWidth < amount) matched = false;
    } else if (feature === "max-width") {
      if (viewportWidth > amount) matched = false;
    } else {
      return false;
    }
    index = close + 1;
  }
  return sawCondition ? matched : false;
}

/**
 * `type` de um `<source>`: so casa o que o baseline de codecs sabe decodificar.
 * Formato atras de capacidade (AVIF, APNG, WebP animado) NAO entra aqui — a
 * capacidade e consultada por quem chama, com o proprio catalogo.
 */
export function ntuiImageMimeIsBaseline(mime: string): boolean {
  if (mime.length === 0) return true;
  return mime === "image/png" ||
    mime === "image/jpeg" ||
    mime === "image/webp" ||
    mime === "image/gif" ||
    mime === "image/svg+xml";
}
