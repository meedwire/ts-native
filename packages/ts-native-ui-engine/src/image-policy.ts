import "native:string";

/**
 * POLITICA DE ORIGEM de imagem.
 *
 * Pura e sem I/O: nao busca, nao decodifica, nao abre arquivo. Ela decide o que
 * PODE ser buscado e quando parar — e existe separada justamente para poder ser
 * testada sem rede, e para que todo host aplique a MESMA regra em vez de cada um
 * inventar a sua.
 *
 * Toda negativa devolve um motivo textual. Politica que so devolve "nao" vira
 * imagem sumida sem explicacao no aplicativo.
 */

export const NTUI_IMAGE_SCHEME_ASSET = 0;
export const NTUI_IMAGE_SCHEME_FILE = 1;
export const NTUI_IMAGE_SCHEME_HTTPS = 2;
export const NTUI_IMAGE_SCHEME_HTTP = 3;
export const NTUI_IMAGE_SCHEME_DATA = 4;
export const NTUI_IMAGE_SCHEME_BLOB = 5;
export const NTUI_IMAGE_SCHEME_UNKNOWN = 6;

// 4 MiB. Uma data URL vive no proprio documento e e decodificada em memoria: sem
// teto, um documento gerado engole a RAM do processo antes de qualquer rede.
export const NTUI_IMAGE_MAX_DATA_URL_BYTES = 4194304;
// 32 MiB de corpo de resposta.
export const NTUI_IMAGE_MAX_RESPONSE_BYTES = 33554432;
// 64 megapixels. Limite de PIXELS, nao de bytes: a bomba de descompressao usa um
// arquivo minusculo que vira gigabytes depois de decodificar.
export const NTUI_IMAGE_MAX_PIXELS = 67108864;

export interface NtuiImageSourceDecision {
  scheme: number;
  allowed: boolean;
  // Vazio quando permitido.
  reason: string;
}

function ntuiImageStartsWith(value: string, prefix: string): boolean {
  if (prefix.length > value.length) return false;
  let index = 0;
  while (index < prefix.length) {
    if (value.charCodeAt(index) !== prefix.charCodeAt(index)) return false;
    index += 1;
  }
  return true;
}

export function ntuiImageClassifyScheme(url: string): number {
  if (ntuiImageStartsWith(url, "https:")) return NTUI_IMAGE_SCHEME_HTTPS;
  if (ntuiImageStartsWith(url, "http:")) return NTUI_IMAGE_SCHEME_HTTP;
  if (ntuiImageStartsWith(url, "data:")) return NTUI_IMAGE_SCHEME_DATA;
  if (ntuiImageStartsWith(url, "blob:")) return NTUI_IMAGE_SCHEME_BLOB;
  if (ntuiImageStartsWith(url, "file:")) return NTUI_IMAGE_SCHEME_FILE;
  // Sem esquema conhecido, mas com `:` antes de qualquer `/`: e um esquema
  // ESTRANHO (javascript:, ftp:, ...), nao um caminho relativo.
  const colon = url.indexOf(":");
  const slash = url.indexOf("/");
  if (colon > 0 && (slash < 0 || colon < slash)) return NTUI_IMAGE_SCHEME_UNKNOWN;
  return NTUI_IMAGE_SCHEME_ASSET;
}

/** Quantidade de bytes que uma data URL base64 produz ao decodificar. */
export function ntuiImageDataUrlByteLength(url: string): number {
  const comma = url.indexOf(",");
  if (comma < 0) return 0;
  const payload = url.length - comma - 1;
  const isBase64 = url.slice(0, comma).indexOf(";base64") >= 0;
  if (!isBase64) return payload;
  let padding = 0;
  if (url.length > 0 && url.charAt(url.length - 1) === "=") padding += 1;
  if (url.length > 1 && url.charAt(url.length - 2) === "=") padding += 1;
  const groups = (payload - (payload % 4)) / 4;
  const bytes = groups * 3 - padding;
  return bytes > 0 ? bytes : 0;
}

/** Os bytes de uma data URL base64. Vazio quando ela nao e base64. */
export function ntuiImageDataUrlBytes(url: string): Uint8Array {
  const comma = url.indexOf(",");
  if (comma < 0 || !url.slice(0, comma).endsWith(";base64")) return new Uint8Array(0);
  const out = new Uint8Array(Math.floor((url.length - comma - 1) * 3 / 4));
  let at = 0, bits = 0, held = 0;
  for (let i = comma + 1; i < url.length; i++) {
    const c = url.charCodeAt(i), v = c >= 65 && c <= 90 ? c - 65 : c >= 97 && c <= 122 ? c - 71 : c >= 48 && c <= 57 ? c + 4 : c === 43 ? 62 : c === 47 ? 63 : -1;
    if (v < 0) continue;
    held = ((held << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out[at] = (held >> bits) & 255; at += 1; }
  }
  return out.subarray(0, at);
}

/**
 * `file:` so dentro das raizes declaradas. Comparacao por PREFIXO DE SEGMENTO:
 * `/var/app` NAO pode liberar `/var/apple`, e um caminho com `..` e recusado
 * antes de qualquer comparacao (normalizar aqui seria adivinhar o que o sistema
 * de arquivos do host faz com link simbolico).
 */
function ntuiImageFileInsideRoots(path: string, roots: string[]): boolean {
  if (path.indexOf("..") >= 0) return false;
  let index = 0;
  while (index < roots.length) {
    const root = roots[index] as string;
    if (root.length > 0 && ntuiImageStartsWith(path, root)) {
      if (path.length === root.length) return true;
      const next = path.charAt(root.length);
      const rootEndsWithSlash = root.charAt(root.length - 1) === "/";
      if (next === "/" || rootEndsWithSlash) return true;
    }
    index += 1;
  }
  return false;
}

export function ntuiImageDecideSource(
  url: string,
  allowDevHttp: boolean,
  fileRoots: string[],
): NtuiImageSourceDecision {
  if (url.length === 0) return { scheme: NTUI_IMAGE_SCHEME_UNKNOWN, allowed: false, reason: "origem vazia" };
  const scheme = ntuiImageClassifyScheme(url);
  if (scheme === NTUI_IMAGE_SCHEME_ASSET) return { scheme, allowed: true, reason: "" };
  if (scheme === NTUI_IMAGE_SCHEME_HTTPS) return { scheme, allowed: true, reason: "" };
  if (scheme === NTUI_IMAGE_SCHEME_BLOB) return { scheme, allowed: true, reason: "" };
  if (scheme === NTUI_IMAGE_SCHEME_HTTP) {
    // HTTP em texto puro so em desenvolvimento, e por CAPACIDADE explicita.
    if (allowDevHttp) return { scheme, allowed: true, reason: "" };
    return { scheme, allowed: false, reason: "http sem a capacidade de desenvolvimento" };
  }
  if (scheme === NTUI_IMAGE_SCHEME_DATA) {
    const bytes = ntuiImageDataUrlByteLength(url);
    if (bytes > NTUI_IMAGE_MAX_DATA_URL_BYTES) {
      return { scheme, allowed: false, reason: "data url acima de 4 MiB" };
    }
    return { scheme, allowed: true, reason: "" };
  }
  if (scheme === NTUI_IMAGE_SCHEME_FILE) {
    const path = url.slice(5);
    const clean = ntuiImageStartsWith(path, "//") ? path.slice(2) : path;
    if (!ntuiImageFileInsideRoots(clean, fileRoots)) {
      return { scheme, allowed: false, reason: "file fora das raizes permitidas" };
    }
    return { scheme, allowed: true, reason: "" };
  }
  return { scheme, allowed: false, reason: "esquema nao suportado" };
}

/**
 * Guarda de decodificacao: tamanho do corpo e area em pixels. Roda ANTES de
 * alocar a superficie — depois de alocar, o estrago ja aconteceu.
 */
export function ntuiImageDecideDecode(
  byteLength: number,
  pixelWidth: number,
  pixelHeight: number,
): NtuiImageSourceDecision {
  if (byteLength > NTUI_IMAGE_MAX_RESPONSE_BYTES) {
    return { scheme: NTUI_IMAGE_SCHEME_UNKNOWN, allowed: false, reason: "resposta acima de 32 MiB" };
  }
  if (pixelWidth <= 0 || pixelHeight <= 0) {
    return { scheme: NTUI_IMAGE_SCHEME_UNKNOWN, allowed: false, reason: "dimensao invalida" };
  }
  if (pixelWidth * pixelHeight > NTUI_IMAGE_MAX_PIXELS) {
    return { scheme: NTUI_IMAGE_SCHEME_UNKNOWN, allowed: false, reason: "area acima de 64 MP" };
  }
  return { scheme: NTUI_IMAGE_SCHEME_UNKNOWN, allowed: true, reason: "" };
}
