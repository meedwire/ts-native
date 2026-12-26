import "native:string";
import { parseColor } from "@meedwire/ts-native-ui-css";
// SVG: leitura de numeros, cores, transformacoes e viewBox. Funcoes puras (sem estado, sem DOM): o mesmo codigo roda no Bun
// (testes) e no nativo. Nomes de topo levam o prefixo `ntuiSvg` (escopo plano unico entre pacotes).

/** Matriz afim [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f (a mesma ordem do `matrix()` do SVG/CSS). */
export type NtuiSvgMatrix = number[];

export function ntuiSvgMatrixIdentity(): NtuiSvgMatrix {
  return [1, 0, 0, 1, 0, 0];
}

function at(values: number[], index: number): number {
  return values[index] ?? 0;
}

/** `left * right`: aplica `right` primeiro, depois `left`. */
export function ntuiSvgMatrixMultiply(left: NtuiSvgMatrix, right: NtuiSvgMatrix): NtuiSvgMatrix {
  const a = at(left, 0), b = at(left, 1), c = at(left, 2), d = at(left, 3), e = at(left, 4), f = at(left, 5);
  const a2 = at(right, 0), b2 = at(right, 1), c2 = at(right, 2), d2 = at(right, 3), e2 = at(right, 4), f2 = at(right, 5);
  return [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f];
}

/** Fator de escala linear medio (raiz do |determinante|): usado para escolher a tolerancia de achatamento. */
export function ntuiSvgMatrixScale(matrix: NtuiSvgMatrix): number {
  const det = at(matrix, 0) * at(matrix, 3) - at(matrix, 1) * at(matrix, 2);
  return Math.sqrt(Math.abs(det));
}

// ---- varredura de numeros ----------------------------------------------------------------------------------------------

export function ntuiSvgIsSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/** Ultimo numero lido por `ntuiSvgScanNumber` e a posicao logo depois dele (retorno por campos: sem alocar objeto por numero). */
let ntuiSvgScanValue = 0;
let ntuiSvgScanEnd = 0;

export function ntuiSvgScannedValue(): number {
  return ntuiSvgScanValue;
}

export function ntuiSvgScannedEnd(): number {
  return ntuiSvgScanEnd;
}

/**
 * Le um numero SVG em `text[start...]` (gramatica do SVG 1.1 "number": sinal, digitos, ponto, expoente). `1.5.5` sao dois
 * numeros (`1.5` e `.5`); `1-2` sao dois. Devolve 1 e preenche valor/fim; 0 se nao ha numero ali.
 */
export function ntuiSvgScanNumber(text: string, start: number): number {
  const n = text.length, sign = start < n ? text.charCodeAt(start) : 0;
  let i = sign === 43 || sign === 45 ? start + 1 : start, digits = 0, whole = 0, after = 0;
  for (let code = i < n ? text.charCodeAt(i) : 0; code >= 48 && code <= 57; code = i < n ? text.charCodeAt(i) : 0) {
    whole = whole * 10 + (code - 48);
    digits += 1;
    i += 1;
  }
  if (i < n && text.charCodeAt(i) === 46) {
    i += 1;
    for (let code = i < n ? text.charCodeAt(i) : 0; code >= 48 && code <= 57; code = i < n ? text.charCodeAt(i) : 0) {
      whole = whole * 10 + (code - 48);
      after += 1;
      i += 1;
    }
    digits += after;
  }
  if (digits === 0) return 0;
  const plain = i;
  if (i < n && (text.charCodeAt(i) === 101 || text.charCodeAt(i) === 69)) {
    let j = i + 1;
    if (j < n && (text.charCodeAt(j) === 43 || text.charCodeAt(j) === 45)) j += 1;
    if (j < n && isDigit(text.charCodeAt(j))) {
      while (j < n && isDigit(text.charCodeAt(j))) j += 1;
      i = j;
    }
  }
  // Ate 15 algarismos a conta com inteiros e uma divisao da o mesmo que `parseFloat`.
  if (i === plain && digits <= 15) {
    let scale = 1;
    for (let k = 0; k < after; k += 1) scale *= 10;
    ntuiSvgScanValue = (sign === 45 ? -whole : whole) / scale;
  } else ntuiSvgScanValue = parseFloat(text.substring(start, i));
  ntuiSvgScanEnd = i;
  return 1;
}

/** Lista de numeros separados por espaco e/ou virgula (`viewBox`, `points`, argumentos de transform). Para no primeiro erro. */
export function ntuiSvgParseNumberList(text: string): number[] {
  const out: number[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    while (i < n && (ntuiSvgIsSpace(text.charCodeAt(i)) || text.charCodeAt(i) === 44)) i += 1;
    if (i >= n) break;
    if (ntuiSvgScanNumber(text, i) === 0) break;
    out.push(ntuiSvgScanValue);
    i = ntuiSvgScanEnd;
  }
  return out;
}

/** Comprimento (`12`, `12px`, `1.5em` ~ 16px/em, `50%` de `percentBase`). Vazio ou invalido: `fallback`. */
export function ntuiSvgParseLength(text: string, percentBase: number, fallback: number): number {
  const t = text.trim();
  if (t.length === 0) return fallback;
  if (ntuiSvgScanNumber(t, 0) === 0) return fallback;
  const value = ntuiSvgScanValue;
  const unit = t.substring(ntuiSvgScanEnd).trim();
  if (unit.length === 0 || unit === "px") return value;
  if (unit === "%") return (value * percentBase) / 100;
  if (unit === "em" || unit === "rem") return value * 16;
  if (unit === "pt") return (value * 4) / 3;
  if (unit === "pc") return value * 16;
  if (unit === "in") return value * 96;
  if (unit === "cm") return (value * 96) / 2.54;
  if (unit === "mm") return (value * 96) / 25.4;
  return fallback;
}

// ---- transform ----------------------------------------------------------------------------------------------------------

/** `transform="translate(..) rotate(..)"`: lista da esquerda para a direita, aplicada da direita para a esquerda (SVG). Erro: identidade. */
export function ntuiSvgParseTransform(text: string): NtuiSvgMatrix {
  let result = ntuiSvgMatrixIdentity();
  const n = text.length;
  let i = 0;
  while (i < n) {
    while (i < n && (ntuiSvgIsSpace(text.charCodeAt(i)) || text.charCodeAt(i) === 44)) i += 1;
    if (i >= n) break;
    const nameStart = i;
    while (i < n && text.charCodeAt(i) !== 40 && !ntuiSvgIsSpace(text.charCodeAt(i))) i += 1;
    const name = text.substring(nameStart, i);
    while (i < n && ntuiSvgIsSpace(text.charCodeAt(i))) i += 1;
    if (i >= n || text.charCodeAt(i) !== 40) return ntuiSvgMatrixIdentity();
    const close = text.indexOf(")", i);
    if (close < 0) return ntuiSvgMatrixIdentity();
    const args = ntuiSvgParseNumberList(text.substring(i + 1, close));
    i = close + 1;
    let m: NtuiSvgMatrix = ntuiSvgMatrixIdentity();
    if (name === "matrix" && args.length === 6) {
      m = args;
    } else if (name === "translate" && (args.length === 1 || args.length === 2)) {
      m = [1, 0, 0, 1, at(args, 0), args.length === 2 ? at(args, 1) : 0];
    } else if (name === "scale" && (args.length === 1 || args.length === 2)) {
      m = [at(args, 0), 0, 0, args.length === 2 ? at(args, 1) : at(args, 0), 0, 0];
    } else if (name === "rotate" && (args.length === 1 || args.length === 3)) {
      const rad = (at(args, 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      m = [cos, sin, -sin, cos, 0, 0];
      if (args.length === 3) {
        const cx = at(args, 1);
        const cy = at(args, 2);
        m = ntuiSvgMatrixMultiply([1, 0, 0, 1, cx, cy], ntuiSvgMatrixMultiply(m, [1, 0, 0, 1, -cx, -cy]));
      }
    } else if (name === "skewX" && args.length === 1) {
      m = [1, 0, Math.tan((at(args, 0) * Math.PI) / 180), 1, 0, 0];
    } else if (name === "skewY" && args.length === 1) {
      m = [1, Math.tan((at(args, 0) * Math.PI) / 180), 0, 1, 0, 0];
    } else {
      return ntuiSvgMatrixIdentity();
    }
    result = ntuiSvgMatrixMultiply(result, m);
  }
  return result;
}

// ---- cor ----------------------------------------------------------------------------------------------------------------

/** Cor do CSS -> [r, g, b, a] em 0..1; `[]` se nao e uma (`none`, `url(#..)`, nome desconhecido). */
export function ntuiSvgParseColor(text: string): number[] {
  const color = parseColor(text);
  return color === null ? [] : [color.r / 255, color.g / 255, color.b / 255, color.a];
}

// ---- viewBox / preserveAspectRatio ---------------------------------------------------------------------------------------

/**
 * Matriz que leva o viewBox (vx, vy, vw, vh) para a caixa de destino (0, 0, boxW, boxH) segundo `preserveAspectRatio`
 * (`none` | `xMinYMin..xMaxYMax` + `meet`|`slice`; padrao `xMidYMid meet`, o do SVG e o que o RN-SVG usa).
 */
export function ntuiSvgViewBoxMatrix(
  vx: number, vy: number, vw: number, vh: number, boxW: number, boxH: number, preserveAspectRatio: string,
): NtuiSvgMatrix {
  if (vw <= 0 || vh <= 0) return ntuiSvgMatrixIdentity();
  let align = "xMidYMid";
  let slice = false;
  const tokens = preserveAspectRatio.trim().split(" ");
  for (let i = 0; i < tokens.length; i += 1) {
    const word = tokens[i] ?? "";
    if (word.length === 0) continue;
    if (word === "slice") slice = true;
    else if (word !== "meet" && word !== "defer") align = word;
  }
  if (align === "none") return [boxW / vw, 0, 0, boxH / vh, 0 - vx * (boxW / vw), 0 - vy * (boxH / vh)];
  const sx = boxW / vw;
  const sy = boxH / vh;
  const scale = slice ? Math.max(sx, sy) : Math.min(sx, sy);
  const freeX = boxW - vw * scale;
  const freeY = boxH - vh * scale;
  const fx = align.indexOf("xMin") === 0 ? 0 : align.indexOf("xMax") === 0 ? 1 : 0.5;
  const fy = align.endsWith("YMin") ? 0 : align.endsWith("YMax") ? 1 : 0.5;
  return [scale, 0, 0, scale, freeX * fx - vx * scale, freeY * fy - vy * scale];
}
