import "native:string";
import { Map } from "native:map";
// Os documentos SVG do app, cada conteudo uma vez: os do JSX e os dos arquivos `<img src="x.svg">`. Quem guarda o desenho e o atlas do motor.
import { ntuiSvgAttr, ntuiSvgIntrinsicSize, ntuiSvgMark, ntuiSvgParseMarkup, type NtuiSvgNode } from "./svg-document.ts";

const ntuiSvgDocIds = new Map<string, number>();
const ntuiSvgDocNodes: NtuiSvgNode[] = [];
const ntuiSvgDocUsesColor: boolean[] = [];
const ntuiSvgDocWidths: number[] = [];
const ntuiSvgDocHeights: number[] = [];

function usesCurrentColor(node: NtuiSvgNode): boolean {
  for (let i = 0; i < node.values.length; i += 1) {
    if ((node.values[i] ?? "").toLowerCase().indexOf("currentcolor") >= 0) return true;
  }
  for (let i = 0; i < node.children.length; i += 1) {
    if (usesCurrentColor(node.children[i] as NtuiSvgNode)) return true;
  }
  return false;
}

/** Registra (ou reaproveita, pela chave de conteudo) um documento. Devolve o id (>= 0) usado nas demais chamadas. */
export function ntuiSvgRegister(contentKey: string, root: NtuiSvgNode): number {
  const found = ntuiSvgDocIds.get(contentKey);
  if (found !== undefined) return found;
  const id = ntuiSvgDocNodes.length;
  ntuiSvgDocIds.set(contentKey, id);
  ntuiSvgDocNodes.push(root);
  ntuiSvgDocUsesColor.push(usesCurrentColor(root));
  const natural = ntuiSvgIntrinsicSize(root);
  ntuiSvgDocWidths.push(natural[0] ?? 300);
  ntuiSvgDocHeights.push(natural[1] ?? 150);
  return id;
}

/** `true` se algum atributo usa `currentColor`: so entao a cor do elemento importa para o desenho. */
export function ntuiSvgDocUsesCurrentColor(id: number): boolean {
  return ntuiSvgDocUsesColor[id] ?? false;
}

/** Tamanho intrinseco do documento em px CSS (atributos `width`/`height` do `<svg>`, senao o do viewBox, senao 300x150). */
export function ntuiSvgDocNaturalWidth(id: number): number {
  return ntuiSvgDocWidths[id] ?? 0;
}

export function ntuiSvgDocNaturalHeight(id: number): number {
  return ntuiSvgDocHeights[id] ?? 0;
}

/** `true` quando o documento diz largura e altura em medida propria; senao so a proporcao dele conta para um fundo. */
export function ntuiSvgDocSized(id: number): boolean {
  const root = ntuiSvgDocNodes[id];
  if (root === undefined) return false;
  const wide = ntuiSvgAttr(root, "width"), tall = ntuiSvgAttr(root, "height");
  return wide !== "" && tall !== "" && !wide.endsWith("%") && !tall.endsWith("%");
}

/** O documento de uma `data:image/svg+xml` (texto com `%XX`, ou base64), ou -1. */
export function ntuiSvgDataDocument(source: string): number {
  const comma = source.indexOf(",");
  if (comma < 0) return -1;
  const body = source.slice(comma + 1), root = ntuiSvgParseMarkup(source.slice(0, comma).endsWith(";base64") ? textOfBase64(body) : textOfPercents(body));
  return root === undefined ? -1 : ntuiSvgRegister(source, root);
}
function hexDigit(code: number): number { return code >= 48 && code <= 57 ? code - 48 : code >= 65 && code <= 70 ? code - 55 : code >= 97 && code <= 102 ? code - 87 : -1; }
// O desenho so usa ASCII: o que passa disso esta em textos e comentarios, que nao sao pintados.
function textOfPercents(raw: string): string {
  let out = "", from = 0;
  for (let i = raw.indexOf("%"); i >= 0 && i + 2 < raw.length; i = raw.indexOf("%", i)) {
    const high = hexDigit(raw.charCodeAt(i + 1)), low = hexDigit(raw.charCodeAt(i + 2));
    i += 1;
    if (high < 0 || low < 0) continue;
    out += raw.slice(from, i - 1) + String.fromCharCode(high * 16 + low);
    from = i + 2;
  }
  return out + raw.slice(from);
}
function textOfBase64(raw: string): string {
  let out = "", bits = 0, held = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i), v = c >= 65 && c <= 90 ? c - 65 : c >= 97 && c <= 122 ? c - 71 : c >= 48 && c <= 57 ? c + 4 : c === 43 ? 62 : c === 47 ? 63 : -1;
    if (v < 0) continue;
    held = ((held << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((held >> bits) & 255); }
  }
  return out;
}

// ---- documentos de ASSETS (`<img src="x.svg">`) --------------------------------------------------------------------------
// O provider le o arquivo na compilacao e registra o texto aqui; o parse e preguicoso (1o uso). O `<img>` consulta este registro
// ANTES do decodificador do host (o ImageIO nao decodifica SVG).
const ntuiSvgAssetPaths: string[] = [];
const ntuiSvgAssetMarkup: string[] = [];
const ntuiSvgAssetDocs: number[] = [];

export function ntuiSvgAssetRegister(path: string, markup: string): void {
  const at = ntuiSvgAssetPaths.indexOf(path);
  if (at >= 0) {
    ntuiSvgAssetMarkup[at] = markup;
    ntuiSvgAssetDocs[at] = -2;
    return;
  }
  ntuiSvgAssetPaths.push(path);
  ntuiSvgAssetMarkup.push(markup);
  ntuiSvgAssetDocs.push(-2);
}

/** Id do documento do asset `path` (relativo a pasta do app), ou -1 se nao ha asset SVG com esse caminho ou o markup nao le. */
export function ntuiSvgAssetDocument(path: string): number {
  const at = ntuiSvgAssetPaths.indexOf(path);
  if (at < 0) return -1;
  const known = ntuiSvgAssetDocs[at] ?? -2;
  if (known !== -2) return known;
  const markup = ntuiSvgAssetMarkup[at] ?? "";
  const root = ntuiSvgParseMarkup(markup);
  const id = root === undefined ? -1 : ntuiSvgRegister("asset:" + path, root);
  ntuiSvgAssetDocs[at] = id;
  return id;
}

/** Deixa em `svg-marks.ts` as marcas do desenho nesse tamanho (ver `ntuiSvgMark`), sem guardar copia: quem chama ja guarda. */
export function ntuiSvgDocumentMark(id: number, width: number, height: number): boolean {
  const root = ntuiSvgDocNodes[id];
  return root !== undefined && ntuiSvgMark(root, width, height);
}
