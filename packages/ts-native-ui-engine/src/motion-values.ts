import { parseValue } from "@meedwire/ts-native-ui-css";
import { FILTER_BLUR, FILTER_HUE, FILTER_SHADOW, filterAmount, filterCallText, filterNothing, ntuiWebFilterList, type FilterCall } from "./filter-spec";
import { ntuiWebTransformSpec, ntuiWebTransformValues } from "./transform-spec";
import { ntuiWebMotionParseNumber, ntuiWebMotionSplitList } from "./motion-timing";

export const NTUI_WEB_MOTION_KIND_NONE = 0;
export const NTUI_WEB_MOTION_KIND_NUMBER = 1;
export const NTUI_WEB_MOTION_KIND_LENGTH = 2;
export const NTUI_WEB_MOTION_KIND_COLOR = 3;
export const NTUI_WEB_MOTION_KIND_TRANSFORM = 4;
export const NTUI_WEB_MOTION_KIND_SHADOW = 5;
export const NTUI_WEB_MOTION_KIND_LENGTH_LIST = 6;
export const NTUI_WEB_MOTION_KIND_INTEGER = 7;
// `visibility` e afins: so o instante da troca importa
export const NTUI_WEB_MOTION_KIND_DISCRETE = 8;

export const NTUI_WEB_MOTION_KIND_FILTER = 9;

export function ntuiWebMotionKindOf(property: string): number {
  if (property === "opacity" || property === "flex-grow" || property === "flex-shrink") return NTUI_WEB_MOTION_KIND_NUMBER;
  if (property === "z-index") return NTUI_WEB_MOTION_KIND_INTEGER;
  if (property === "transform") return NTUI_WEB_MOTION_KIND_TRANSFORM;
  if (property === "box-shadow") return NTUI_WEB_MOTION_KIND_SHADOW;
  if (property === "filter" || property === "backdrop-filter") return NTUI_WEB_MOTION_KIND_FILTER;
  if (property === "transform-origin" || property === "border-top-left-radius" || property === "border-top-right-radius" ||
    property === "border-bottom-right-radius" || property === "border-bottom-left-radius") return NTUI_WEB_MOTION_KIND_LENGTH_LIST;
  if (property === "color" || property === "background-color" || property === "text-decoration-color" ||
    (property.length > 7 && property.slice(0, 7) === "border-" && property.slice(property.length - 6) === "-color")) return NTUI_WEB_MOTION_KIND_COLOR;
  if (property === "visibility") return NTUI_WEB_MOTION_KIND_DISCRETE;
  if (
    property === "width" || property === "height" || property === "min-width" || property === "min-height" ||
    property === "max-width" || property === "max-height" || property === "top" || property === "right" ||
    property === "bottom" || property === "left" || property === "font-size" || property === "letter-spacing" ||
    property === "line-height" || property === "row-gap" || property === "column-gap" || property === "flex-basis" ||
    (property.length > 7 && property.slice(0, 7) === "margin-") ||
    (property.length > 8 && property.slice(0, 8) === "padding-") ||
    (property.length > 7 && property.slice(0, 7) === "border-" && property.slice(property.length - 6) === "-width")
  ) return NTUI_WEB_MOTION_KIND_LENGTH;
  return NTUI_WEB_MOTION_KIND_NONE;
}

// Propriedades cujo valor nao pode ser negativo (o resultado de um easing com overshoot e travado em 0).
function ntuiWebMotionIsNonNegative(property: string): boolean {
  if (property === "width" || property === "height" || property === "min-width" || property === "min-height" ||
    property === "font-size" || property === "flex-grow" || property === "flex-shrink" || property === "row-gap" ||
    property === "column-gap" || property === "flex-basis" || property === "max-width" || property === "max-height") return true;
  if (property.length > 8 && property.slice(0, 8) === "padding-") return true;
  if (property.length > 7 && property.slice(0, 7) === "border-" && (property.slice(property.length - 6) === "-width" || property.slice(property.length - 7) === "-radius")) return true;
  return false;
}

// Atalhos que a lista `transition-property` e o `@keyframes` aceitam e que viram longhands animaveis.
// Devolve a lista de longhands ou [] quando `property` nao e atalho.
export function ntuiWebMotionLonghandsOf(property: string): string[] {
  if (property === "margin") return ["margin-top", "margin-right", "margin-bottom", "margin-left"];
  if (property === "padding") return ["padding-top", "padding-right", "padding-bottom", "padding-left"];
  if (property === "border-radius") return ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
  if (property === "border-color") return ["border-top-color", "border-right-color", "border-bottom-color", "border-left-color"];
  if (property === "border-width") return ["border-top-width", "border-right-width", "border-bottom-width", "border-left-width"];
  if (property === "gap") return ["row-gap", "column-gap"];
  if (property === "inset") return ["top", "right", "bottom", "left"];
  return [];
}

function ntuiWebMotionValueIsSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

// Divide no nivel de cima em corridas de espaco (fora de parenteses).
export function ntuiWebMotionSplitSpaces(source: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let i = 0;
  while (i < source.length) {
    const code = source.charCodeAt(i);
    if (code === 40) depth += 1;
    else if (code === 41 && depth > 0) depth -= 1;
    if (depth === 0 && ntuiWebMotionValueIsSpace(code)) {
      if (start >= 0) {
        out.push(source.slice(start, i));
        start = -1;
      }
    } else if (start < 0) start = i;
    i += 1;
  }
  if (start >= 0) out.push(source.slice(start));
  return out;
}

function ntuiWebMotionFmt(value: number): string {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded === 0 ? "0" : String(rounded);
}

function ntuiWebMotionLerp(a: number, b: number, p: number): number {
  return a + (b - a) * p;
}

// ---- comprimento -----------------------------------------------------------------------------------

// Resultado de ntuiWebMotionScanLength: numero e unidade ("px", "%", "" para 0 sem unidade); unidade "?" = nao e
// comprimento simples (calc, auto, palavra-chave).
let ntuiWebMotionLengthNumber = 0;
let ntuiWebMotionLengthUnit = "?";

function ntuiWebMotionScanLength(text: string): boolean {
  const source = text.trim().toLowerCase();
  ntuiWebMotionLengthUnit = "?";
  ntuiWebMotionLengthNumber = 0;
  if (source.length === 0) return false;
  let end = source.length;
  while (end > 0) {
    const code = source.charCodeAt(end - 1);
    if ((code >= 97 && code <= 122) || code === 37) end -= 1;
    else break;
  }
  const numberText = source.slice(0, end);
  const unit = source.slice(end);
  const value = ntuiWebMotionParseNumber(numberText);
  if (Number.isNaN(value)) return false;
  if (unit.length === 0 && value !== 0) return false;
  ntuiWebMotionLengthNumber = value;
  ntuiWebMotionLengthUnit = unit;
  return true;
}

// Interpola dois comprimentos; undefined = incompativeis (discreto).
function ntuiWebMotionLerpLength(from: string, to: string, p: number): string | undefined {
  if (!ntuiWebMotionScanLength(from)) return undefined;
  const a = ntuiWebMotionLengthNumber;
  const unitA = ntuiWebMotionLengthUnit;
  if (!ntuiWebMotionScanLength(to)) return undefined;
  const b = ntuiWebMotionLengthNumber;
  const unitB = ntuiWebMotionLengthUnit;
  let unit = unitA;
  // Zero combina com qualquer unidade.
  if (unitA.length === 0 || (a === 0 && unitB.length !== 0)) unit = unitB;
  else if (unitB.length !== 0 && unitB !== unitA && b !== 0) return undefined;
  const value = ntuiWebMotionLerp(a, b, p);
  return value === 0 && unit.length === 0 ? "0" : ntuiWebMotionFmt(value) + (value === 0 && unit === "%" ? "%" : unit);
}

function ntuiWebMotionLerpLengthList(from: string, to: string, p: number): string | undefined {
  const a = ntuiWebMotionSplitSpaces(from.trim());
  const b = ntuiWebMotionSplitSpaces(to.trim());
  if (a.length === 0 || a.length !== b.length) return undefined;
  let out = "";
  let i = 0;
  while (i < a.length) {
    const part = ntuiWebMotionLerpLength(a[i] ?? "", b[i] ?? "", p);
    if (part === undefined) return undefined;
    out += (i > 0 ? " " : "") + part;
    i += 1;
  }
  return out;
}

// ---- cor ---------------------------------------------------------------------------------------------

// Cor lida por ntuiWebMotionScanColor: r, g, b em 0..255 e alfa em 0..1.
const ntuiWebMotionColorOut: number[] = [0, 0, 0, 1];

function ntuiWebMotionScanColor(text: string, current: string): boolean {
  let source = text.trim();
  if (source.toLowerCase() === "currentcolor") source = current;
  const value = parseValue("color", source);
  if (value.kind !== "color") return false;
  ntuiWebMotionColorOut[0] = value.r;
  ntuiWebMotionColorOut[1] = value.g;
  ntuiWebMotionColorOut[2] = value.b;
  ntuiWebMotionColorOut[3] = value.a;
  return true;
}

function ntuiWebMotionClamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

function ntuiWebMotionColorText(r: number, g: number, b: number, a: number): string {
  const alpha = Math.round(ntuiWebMotionClamp(a, 0, 1) * 100000) / 100000;
  return "rgba(" + Math.round(ntuiWebMotionClamp(r, 0, 255)) + ", " + Math.round(ntuiWebMotionClamp(g, 0, 255)) + ", " + Math.round(ntuiWebMotionClamp(b, 0, 255)) + ", " + alpha + ")";
}

// sRGB com alfa pre-multiplicado (Color 4 §12.3): a cor intermediaria so e "mais clara" quando o alfa deixa.
function ntuiWebMotionLerpColor(from: string, to: string, p: number, current: string): string | undefined {
  if (!ntuiWebMotionScanColor(from, current)) return undefined;
  const r0 = ntuiWebMotionColorOut[0] ?? 0;
  const g0 = ntuiWebMotionColorOut[1] ?? 0;
  const b0 = ntuiWebMotionColorOut[2] ?? 0;
  const a0 = ntuiWebMotionColorOut[3] ?? 1;
  if (!ntuiWebMotionScanColor(to, current)) return undefined;
  const r1 = ntuiWebMotionColorOut[0] ?? 0;
  const g1 = ntuiWebMotionColorOut[1] ?? 0;
  const b1 = ntuiWebMotionColorOut[2] ?? 0;
  const a1 = ntuiWebMotionColorOut[3] ?? 1;
  const alpha = ntuiWebMotionClamp(ntuiWebMotionLerp(a0, a1, p), 0, 1);
  if (alpha <= 0) return "rgba(0, 0, 0, 0)";
  const r = ntuiWebMotionLerp(r0 * a0, r1 * a1, p) / alpha;
  const g = ntuiWebMotionLerp(g0 * a0, g1 * a1, p) / alpha;
  const b = ntuiWebMotionLerp(b0 * a0, b1 * a1, p) / alpha;
  return ntuiWebMotionColorText(r, g, b, alpha);
}

// ---- transform ---------------------------------------------------------------------------------------

// Funcao canonica: tipo 1 translate (a, b lengths em texto), 2 scale (numeros), 3 rotate (graus), 4 skew (graus),
// 5 matrix (6 numeros). `ok` = false quando o texto nao e entendido.
export interface NtuiWebMotionTfFunction {
  type: number;
  // texto dos comprimentos (translate) e numeros (demais), nas posicoes 0..5
  text: string[];
  num: number[];
  // translate: os dois comprimentos em px (NaN = unidade que nao e px: so o texto sabe interpolar)
  px: number[];
}

function ntuiWebMotionAngle(text: string): number {
  const source = text.trim().toLowerCase();
  if (source === "0") return 0;
  if (source.length > 4 && source.slice(source.length - 4) === "turn") return ntuiWebMotionParseNumber(source.slice(0, source.length - 4)) * 360;
  if (source.length > 4 && source.slice(source.length - 4) === "grad") return ntuiWebMotionParseNumber(source.slice(0, source.length - 4)) * 0.9;
  if (source.length > 3 && source.slice(source.length - 3) === "deg") return ntuiWebMotionParseNumber(source.slice(0, source.length - 3));
  if (source.length > 3 && source.slice(source.length - 3) === "rad") return (ntuiWebMotionParseNumber(source.slice(0, source.length - 3)) * 180) / Math.PI;
  return Number.NaN;
}

// Comprimento em px de um texto simples ("12px", "0"); NaN para qualquer outra unidade (%, em, calc...).
function ntuiWebMotionPxOf(text: string): number {
  if (!ntuiWebMotionScanLength(text)) return Number.NaN;
  if (ntuiWebMotionLengthNumber === 0) return 0;
  return ntuiWebMotionLengthUnit === "px" ? ntuiWebMotionLengthNumber : Number.NaN;
}

function ntuiWebMotionTfNew(type: number): NtuiWebMotionTfFunction {
  return { type, text: ["0px", "0px"], num: [0, 0, 0, 0, 0, 0], px: [0, 0] };
}

function ntuiWebMotionTfIdentity(type: number): NtuiWebMotionTfFunction {
  const f = ntuiWebMotionTfNew(type);
  if (type === 2) {
    f.num[0] = 1;
    f.num[1] = 1;
  } else if (type === 5) {
    f.num[0] = 1;
    f.num[3] = 1;
  }
  return f;
}

function ntuiWebMotionTfParseList(source: string): NtuiWebMotionTfFunction[] | undefined {
  const calls = ntuiWebMotionSplitSpaces(source.trim());
  const out: NtuiWebMotionTfFunction[] = [];
  let i = 0;
  while (i < calls.length) {
    const call = calls[i] ?? "";
    i += 1;
    const open = call.indexOf("(");
    if (open <= 0 || call.charCodeAt(call.length - 1) !== 41) return undefined;
    const name = call.slice(0, open).toLowerCase();
    const args = ntuiWebMotionSplitList(call.slice(open + 1, call.length - 1));
    if (name === "translate" || name === "translatex" || name === "translatey") {
      const f = ntuiWebMotionTfNew(1);
      if (name === "translatex") {
        if (args.length !== 1) return undefined;
        f.text[0] = args[0] ?? "0px";
      } else if (name === "translatey") {
        if (args.length !== 1) return undefined;
        f.text[1] = args[0] ?? "0px";
      } else {
        if (args.length < 1 || args.length > 2) return undefined;
        f.text[0] = args[0] ?? "0px";
        if (args.length === 2) f.text[1] = args[1] ?? "0px";
      }
      f.px[0] = ntuiWebMotionPxOf(f.text[0] ?? "0px");
      f.px[1] = ntuiWebMotionPxOf(f.text[1] ?? "0px");
      out.push(f);
    } else if (name === "scale" || name === "scalex" || name === "scaley") {
      const f = ntuiWebMotionTfIdentity(2);
      const first = ntuiWebMotionParseNumber(args[0] ?? "");
      if (Number.isNaN(first)) return undefined;
      if (name === "scalex") f.num[0] = first;
      else if (name === "scaley") f.num[1] = first;
      else {
        f.num[0] = first;
        f.num[1] = first;
        if (args.length === 2) {
          const second = ntuiWebMotionParseNumber(args[1] ?? "");
          if (Number.isNaN(second)) return undefined;
          f.num[1] = second;
        } else if (args.length !== 1) return undefined;
      }
      out.push(f);
    } else if (name === "rotate" || name === "rotatez") {
      if (args.length !== 1) return undefined;
      const f = ntuiWebMotionTfNew(3);
      const angle = ntuiWebMotionAngle(args[0] ?? "");
      if (Number.isNaN(angle)) return undefined;
      f.num[0] = angle;
      out.push(f);
    } else if (name === "skew" || name === "skewx" || name === "skewy") {
      const f = ntuiWebMotionTfNew(4);
      const first = ntuiWebMotionAngle(args[0] ?? "");
      if (Number.isNaN(first)) return undefined;
      if (name === "skewy") f.num[1] = first;
      else {
        f.num[0] = first;
        if (name === "skew" && args.length === 2) {
          const second = ntuiWebMotionAngle(args[1] ?? "");
          if (Number.isNaN(second)) return undefined;
          f.num[1] = second;
        }
      }
      out.push(f);
    } else if (name === "matrix") {
      if (args.length !== 6) return undefined;
      const f = ntuiWebMotionTfNew(5);
      let k = 0;
      while (k < 6) {
        const n = ntuiWebMotionParseNumber(args[k] ?? "");
        if (Number.isNaN(n)) return undefined;
        f.num[k] = n;
        k += 1;
      }
      out.push(f);
    } else return undefined;
  }
  return out;
}

function ntuiWebMotionTfFormat(list: NtuiWebMotionTfFunction[]): string {
  let out = "";
  let i = 0;
  while (i < list.length) {
    const f = list[i] as NtuiWebMotionTfFunction;
    if (i > 0) out += " ";
    if (f.type === 1) out += "translate(" + f.text[0] + ", " + f.text[1] + ")";
    else if (f.type === 2) out += "scale(" + ntuiWebMotionFmt(f.num[0] ?? 1) + ", " + ntuiWebMotionFmt(f.num[1] ?? 1) + ")";
    else if (f.type === 3) out += "rotate(" + ntuiWebMotionFmt(f.num[0] ?? 0) + "deg)";
    else if (f.type === 4) out += "skew(" + ntuiWebMotionFmt(f.num[0] ?? 0) + "deg, " + ntuiWebMotionFmt(f.num[1] ?? 0) + "deg)";
    else {
      out += "matrix(" + ntuiWebMotionFmt(f.num[0] ?? 1) + ", " + ntuiWebMotionFmt(f.num[1] ?? 0) + ", " + ntuiWebMotionFmt(f.num[2] ?? 0) + ", " +
        ntuiWebMotionFmt(f.num[3] ?? 1) + ", " + ntuiWebMotionFmt(f.num[4] ?? 0) + ", " + ntuiWebMotionFmt(f.num[5] ?? 0) + ")";
    }
    i += 1;
  }
  return out;
}

// Matriz 2D da lista (a b c d e f), com a origem em 0 0 e `%` de translate contra caixa 0x0 (o motor nao conhece a
// caixa aqui): so o fallback de listas incompativeis usa isto.
function ntuiWebMotionTfMatrix(text: string, out: number[]): boolean {
  const spec = ntuiWebTransformSpec(text, "0 0", 0, 0, 16);
  if (spec.length === 0) {
    if (text.trim().length === 0 || text.trim().toLowerCase() === "none") {
      out[0] = 1; out[1] = 0; out[2] = 0; out[3] = 1; out[4] = 0; out[5] = 0;
      return true;
    }
    return false;
  }
  let i = 0;
  while (i < 6) {
    out[i] = ntuiWebTransformValues[i] ?? 0;
    i += 1;
  }
  return true;
}

// Decomposicao 2D (CSS Transforms 1 §"Interpolation of matrices", 2D): translacao, escala, cisalhamento, angulo.
// Saida: [tx, ty, sx, sy, shear, angleRad].
function ntuiWebMotionDecompose(m: number[], out: number[]): boolean {
  let a = m[0] ?? 1;
  let b = m[1] ?? 0;
  let c = m[2] ?? 0;
  let d = m[3] ?? 1;
  if (a * d - b * c === 0) return false;
  let sx = Math.sqrt(a * a + b * b);
  a = a / sx;
  b = b / sx;
  let shear = a * c + b * d;
  c = c - a * shear;
  d = d - b * shear;
  const sy = Math.sqrt(c * c + d * d);
  c = c / sy;
  d = d / sy;
  shear = shear / sy;
  let sy2 = sy;
  if (a * d - b * c < 0) {
    a = -a;
    b = -b;
    shear = -shear;
    sx = -sx;
  }
  out[0] = m[4] ?? 0;
  out[1] = m[5] ?? 0;
  out[2] = sx;
  out[3] = sy2;
  out[4] = shear;
  out[5] = Math.atan2(b, a);
  return true;
}

function ntuiWebMotionLerpMatrix(from: string, to: string, p: number): string | undefined {
  const m0: number[] = [1, 0, 0, 1, 0, 0];
  const m1: number[] = [1, 0, 0, 1, 0, 0];
  if (!ntuiWebMotionTfMatrix(from, m0) || !ntuiWebMotionTfMatrix(to, m1)) return undefined;
  const d0: number[] = [0, 0, 1, 1, 0, 0];
  const d1: number[] = [0, 0, 1, 1, 0, 0];
  if (!ntuiWebMotionDecompose(m0, d0) || !ntuiWebMotionDecompose(m1, d1)) return undefined;
  let angle0 = d0[5] ?? 0;
  const angle1 = d1[5] ?? 0;
  if (Math.abs(angle0 - angle1) > Math.PI) {
    if (angle0 < angle1) angle0 += 2 * Math.PI;
    else angle0 -= 2 * Math.PI;
  }
  const tx = ntuiWebMotionLerp(d0[0] ?? 0, d1[0] ?? 0, p);
  const ty = ntuiWebMotionLerp(d0[1] ?? 0, d1[1] ?? 0, p);
  const sx = ntuiWebMotionLerp(d0[2] ?? 1, d1[2] ?? 1, p);
  const sy = ntuiWebMotionLerp(d0[3] ?? 1, d1[3] ?? 1, p);
  const shear = ntuiWebMotionLerp(d0[4] ?? 0, d1[4] ?? 0, p);
  const angle = ntuiWebMotionLerp(angle0, angle1, p);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // M = T * R * Shear * S
  const ma = cos * sx;
  const mb = sin * sx;
  const mc = (cos * shear - sin) * sy;
  const md = (sin * shear + cos) * sy;
  return "matrix(" + ntuiWebMotionFmt(ma) + ", " + ntuiWebMotionFmt(mb) + ", " + ntuiWebMotionFmt(mc) + ", " + ntuiWebMotionFmt(md) + ", " + ntuiWebMotionFmt(tx) + ", " + ntuiWebMotionFmt(ty) + ")";
}

// As duas listas, funcao a funcao, com `none` ja trocado pela identidade da outra; undefined = texto que nao se entende.
export function ntuiWebMotionTfPair(from: string, to: string): NtuiWebMotionTfFunction[][] | undefined {
  const fromIsNone = from.trim().toLowerCase() === "none" || from.trim().length === 0;
  const toIsNone = to.trim().toLowerCase() === "none" || to.trim().length === 0;
  if (fromIsNone && toIsNone) return [[], []];
  const a = fromIsNone ? undefined : ntuiWebMotionTfParseList(from);
  const b = toIsNone ? undefined : ntuiWebMotionTfParseList(to);
  if ((!fromIsNone && a === undefined) || (!toIsNone && b === undefined)) return undefined;
  let listA = a ?? [];
  let listB = b ?? [];
  // `none` vira a lista identidade da outra
  if (fromIsNone) {
    listA = [];
    let i = 0;
    while (i < listB.length) {
      listA.push(ntuiWebMotionTfIdentity((listB[i] as NtuiWebMotionTfFunction).type));
      i += 1;
    }
  } else if (toIsNone) {
    listB = [];
    let i = 0;
    while (i < listA.length) {
      listB.push(ntuiWebMotionTfIdentity((listA[i] as NtuiWebMotionTfFunction).type));
      i += 1;
    }
  }
  return [listA, listB];
}

function ntuiWebMotionLerpTransform(from: string, to: string, p: number): string | undefined {
  const pair = ntuiWebMotionTfPair(from, to);
  if (pair === undefined) return undefined;
  const listA = pair[0] ?? [];
  const listB = pair[1] ?? [];
  if (listA.length === 0 && listB.length === 0) return "none";
  let matching = listA.length === listB.length;
  let i = 0;
  while (matching && i < listA.length) {
    if ((listA[i] as NtuiWebMotionTfFunction).type !== (listB[i] as NtuiWebMotionTfFunction).type) matching = false;
    i += 1;
  }
  if (!matching) return ntuiWebMotionLerpMatrix(from, to, p);
  const out: NtuiWebMotionTfFunction[] = [];
  i = 0;
  while (i < listA.length) {
    const fa = listA[i] as NtuiWebMotionTfFunction;
    const fb = listB[i] as NtuiWebMotionTfFunction;
    const f = ntuiWebMotionTfNew(fa.type);
    if (fa.type === 1) {
      const x = ntuiWebMotionLerpLength(fa.text[0] ?? "0px", fb.text[0] ?? "0px", p);
      const y = ntuiWebMotionLerpLength(fa.text[1] ?? "0px", fb.text[1] ?? "0px", p);
      if (x === undefined || y === undefined) return undefined;
      f.text[0] = x === "0" ? "0px" : x;
      f.text[1] = y === "0" ? "0px" : y;
    } else {
      let k = 0;
      while (k < 6) {
        f.num[k] = ntuiWebMotionLerp(fa.num[k] ?? 0, fb.num[k] ?? 0, p);
        k += 1;
      }
    }
    out.push(f);
    i += 1;
  }
  return ntuiWebMotionTfFormat(out);
}

// ---- box-shadow --------------------------------------------------------------------------------------

interface NtuiWebMotionShadow {
  inset: boolean;
  lengths: string[];
  color: string;
}

function ntuiWebMotionShadowParse(layer: string): NtuiWebMotionShadow | undefined {
  const tokens = ntuiWebMotionSplitSpaces(layer.trim());
  const shadow: NtuiWebMotionShadow = { inset: false, lengths: [], color: "" };
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i] ?? "";
    i += 1;
    if (token.toLowerCase() === "inset") shadow.inset = true;
    else if (ntuiWebMotionScanLength(token)) shadow.lengths.push(token);
    else if (shadow.color.length === 0) shadow.color = token;
    else return undefined;
  }
  if (shadow.lengths.length < 2 || shadow.lengths.length > 4) return undefined;
  while (shadow.lengths.length < 4) shadow.lengths.push("0px");
  if (shadow.color.length === 0) shadow.color = "currentcolor";
  return shadow;
}

function ntuiWebMotionLerpShadow(from: string, to: string, p: number, current: string): string | undefined {
  const fromNone = from.trim().toLowerCase() === "none";
  const toNone = to.trim().toLowerCase() === "none";
  const layersA = fromNone ? [] : ntuiWebMotionSplitList(from);
  const layersB = toNone ? [] : ntuiWebMotionSplitList(to);
  const a: NtuiWebMotionShadow[] = [];
  const b: NtuiWebMotionShadow[] = [];
  let i = 0;
  while (i < layersA.length) {
    const s = ntuiWebMotionShadowParse(layersA[i] ?? "");
    if (s === undefined) return undefined;
    a.push(s);
    i += 1;
  }
  i = 0;
  while (i < layersB.length) {
    const s = ntuiWebMotionShadowParse(layersB[i] ?? "");
    if (s === undefined) return undefined;
    b.push(s);
    i += 1;
  }
  const count = a.length > b.length ? a.length : b.length;
  let out = "";
  i = 0;
  while (i < count) {
    const sa = i < a.length ? (a[i] as NtuiWebMotionShadow) : undefined;
    const sb = i < b.length ? (b[i] as NtuiWebMotionShadow) : undefined;
    const base = sa ?? sb;
    if (base === undefined) return undefined;
    const x = sa ?? { inset: base.inset, lengths: ["0px", "0px", "0px", "0px"], color: "rgba(0, 0, 0, 0)" };
    const y = sb ?? { inset: base.inset, lengths: ["0px", "0px", "0px", "0px"], color: "rgba(0, 0, 0, 0)" };
    if (x.inset !== y.inset) return undefined;
    let layer = x.inset ? "inset " : "";
    let k = 0;
    while (k < 4) {
      const part = ntuiWebMotionLerpLength(x.lengths[k] ?? "0px", y.lengths[k] ?? "0px", p);
      if (part === undefined) return undefined;
      layer += (part === "0" ? "0px" : part) + " ";
      k += 1;
    }
    const color = ntuiWebMotionLerpColor(x.color, y.color, p, current);
    if (color === undefined) return undefined;
    layer += color;
    out += (i > 0 ? ", " : "") + layer;
    i += 1;
  }
  return out.length === 0 ? "none" : out;
}

// ---- filter ------------------------------------------------------------------------------------------

// Dois comprimentos de unidades diferentes se encontram numa conta, que o estilo resolve.
function ntuiWebMotionMixLength(from: string, to: string, p: number): string {
  return ntuiWebMotionLerpLength(from, to, p) ?? "calc(" + from + " * " + ntuiWebMotionFmt(1 - p) + " + " + to + " * " + ntuiWebMotionFmt(p) + ")";
}
// A funcao que nao muda nada, para a lista mais curta (Filter Effects 1, "Interpolation of Filters").
function ntuiWebMotionFilterNothing(call: FilterCall): FilterCall {
  return { kind: call.kind, amount: filterNothing(call.kind), lengths: call.lengths.map(() => "0px"), color: call.kind === FILTER_SHADOW ? "rgba(0, 0, 0, 0)" : "" };
}
function ntuiWebMotionLerpFilter(from: string, to: string, p: number, current: string): string | undefined {
  const a = ntuiWebFilterList(from), b = ntuiWebFilterList(to);
  if (a === undefined || b === undefined) return undefined;
  const count = Math.max(a.length, b.length), out: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = a[i] ?? ntuiWebMotionFilterNothing(b[i]!), y = b[i] ?? ntuiWebMotionFilterNothing(a[i]!), kind = x.kind;
    if (kind !== y.kind) return undefined;
    const color = kind !== FILTER_SHADOW || x.color === y.color ? x.color : ntuiWebMotionLerpColor(x.color || "currentcolor", y.color || "currentcolor", p, current);
    if (color === undefined) return undefined;
    const lengths = x.lengths.map((length, k) => {
      const mixed = ntuiWebMotionMixLength(length, y.lengths[k] ?? "0px", p);
      return mixed.startsWith("-") && (kind === FILTER_BLUR || k === 2) ? "0px" : mixed;
    });
    const amount = ntuiWebMotionLerp(x.amount, y.amount, p);
    out.push(filterCallText({ kind, amount: kind === FILTER_HUE ? amount : filterAmount(kind, amount), lengths, color }));
  }
  return out.length === 0 ? "none" : out.join(" ");
}

// Valor intermediario de `property` entre os textos `from` e `to` no progresso `p` (pode sair de [0, 1] com easing
// de overshoot). `current` = a cor do texto do elemento, para `currentcolor`. Valor discreto/incompativel: o texto
// de `from` antes de 50%, o de `to` depois.
export function ntuiWebMotionInterpolate(property: string, from: string, to: string, p: number, current: string): string {
  const kind = ntuiWebMotionKindOf(property);
  let result: string | undefined = undefined;
  if (kind === NTUI_WEB_MOTION_KIND_NUMBER || kind === NTUI_WEB_MOTION_KIND_INTEGER) {
    const a = ntuiWebMotionParseNumber(from);
    const b = ntuiWebMotionParseNumber(to);
    if (!Number.isNaN(a) && !Number.isNaN(b)) {
      let v = ntuiWebMotionLerp(a, b, p);
      if (property === "opacity") v = ntuiWebMotionClamp(v, 0, 1);
      else if (ntuiWebMotionIsNonNegative(property) && v < 0) v = 0;
      if (kind === NTUI_WEB_MOTION_KIND_INTEGER) v = Math.round(v);
      result = ntuiWebMotionFmt(v);
    }
  } else if (kind === NTUI_WEB_MOTION_KIND_LENGTH) {
    result = ntuiWebMotionLerpLength(from, to, p);
    if (result !== undefined && ntuiWebMotionIsNonNegative(property) && result.charCodeAt(0) === 45) result = "0";
  } else if (kind === NTUI_WEB_MOTION_KIND_LENGTH_LIST) {
    result = ntuiWebMotionLerpLengthList(from, to, p);
    if (result !== undefined && ntuiWebMotionIsNonNegative(property) && result.charCodeAt(0) === 45) result = "0";
  } else if (kind === NTUI_WEB_MOTION_KIND_COLOR) {
    result = ntuiWebMotionLerpColor(from, to, p, current);
  } else if (kind === NTUI_WEB_MOTION_KIND_TRANSFORM) {
    result = ntuiWebMotionLerpTransform(from, to, p);
  } else if (kind === NTUI_WEB_MOTION_KIND_SHADOW) {
    result = ntuiWebMotionLerpShadow(from, to, p, current);
  } else if (kind === NTUI_WEB_MOTION_KIND_FILTER) {
    result = ntuiWebMotionLerpFilter(from, to, p, current);
  }
  if (result !== undefined) return result;
  return p < 0.5 ? from : to;
}
