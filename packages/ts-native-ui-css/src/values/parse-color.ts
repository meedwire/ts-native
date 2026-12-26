import "native:string";
import type { ParsedColorValue } from "../types";
import { lower, startsWithIgnoreCase, trim } from "../utils/string";
import { splitSpaceTopLevel, splitTopLevel } from "../utils/split";
import { findNamedColor, isSystemColorName } from "./color-keywords";
import { col } from "./factories";
import {
  convertColor, hueChannel, SPACE_A98, SPACE_HSL, SPACE_HWB, SPACE_LAB, SPACE_LCH, SPACE_LINEAR, SPACE_OKLAB, SPACE_OKLCH, SPACE_P3, SPACE_PROPHOTO, SPACE_REC2020, SPACE_RGB, SPACE_XYZ,
  SPACE_XYZ50,
} from "./color-spaces";
import { parseMathNumber } from "./parse-math";
import { parseNumber } from "./parse-number";

export function parseHexDigit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

export function hex2(value: number): string {
  const clamped = value <= 0 ? 0 : value >= 255 ? 255 : value | 0;
  const hi = clamped >> 4;
  const lo = clamped & 15;
  const digits = "0123456789abcdef";
  return digits.charAt(hi) + digits.charAt(lo);
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function roundChannel(value: number): number {
  const clamped = clamp(value, 0, 255);
  let whole = 0;
  while (whole + 1 <= clamped && whole < 255) {
    whole = whole + 1;
  }
  return clamped - whole >= 0.5 && whole < 255 ? whole + 1 : whole;
}

function normalizeUnitNumber(value: number): number {
  return clamp(value, 0, 1);
}

function makeColor(
  r: number,
  g: number,
  b: number,
  a: number,
  text: string,
): ParsedColorValue {
  return col(r, g, b, a, text);
}

export function colorTextFromRgba(
  r: number,
  g: number,
  b: number,
  a: number,
): string {
  return colorTextFromHexRgba(r, g, b, a);
}

function colorTextFromHexRgba(r: number, g: number, b: number, a: number): string {
  const alphaByte = roundChannel(a * 255);
  return colorTextFromAlphaByte(r, g, b, alphaByte);
}

function colorTextFromAlphaByte(r: number, g: number, b: number, alphaByte: number): string {
  if (alphaByte <= 0) return "transparent";
  const out = "#" + hex2(r) + hex2(g) + hex2(b);
  if (alphaByte >= 255) return out;
  return out + hex2(alphaByte);
}

function alphaByteFromRaw(raw: string): number | null {
  const value = trim(raw);
  if (value.length === 0) return null;
  let index = 0;
  if (value.charCodeAt(0) === 45) return 0;
  if (value.charCodeAt(0) === 43) index = 1;
  let scaled = 0;
  let scale = 1;
  let foundDigit = false;
  while (index < value.length) {
    const code = value.charCodeAt(index);
    if (code < 48 || code > 57) break;
    foundDigit = true;
    scaled = scaled * 10 + code - 48;
    index += 1;
  }
  if (index < value.length && value.charCodeAt(index) === 46) {
    index += 1;
    while (index < value.length) {
      const code = value.charCodeAt(index);
      if (code < 48 || code > 57) break;
      foundDigit = true;
      scaled = scaled * 10 + code - 48;
      scale = scale * 10;
      index += 1;
    }
  }
  if (!foundDigit) return null;
  let denominator = scale;
  if (index < value.length && value.charCodeAt(index) === 37 && index + 1 === value.length) {
    denominator = denominator * 100;
  } else if (index !== value.length) {
    return null;
  }
  const numerator = scaled * 255;
  const maxNumerator = denominator * 255;
  if (numerator >= maxNumerator) return 255;
  return ((numerator + ((denominator / 2) | 0)) / denominator) | 0;
}

function parseNumberOrPercent(raw: string, percentageScale: number): number | null {
  const value = trim(raw);
  if (value.length === 0) return null;
  if (lower(value) === "none") return 0;
  if (value.charCodeAt(value.length - 1) === 37) {
    const numeric = parseNumber(value.slice(0, value.length - 1));
    if (numeric === null) return null;
    return numeric * percentageScale * 0.01;
  }
  return parseNumber(value);
}

function parseAlpha(raw: string): number | null {
  const value = trim(raw);
  if (value.length === 0) return null;
  let index = 0;
  let sign = 1;
  if (value.charCodeAt(0) === 45) {
    sign = -1;
    index = 1;
  } else if (value.charCodeAt(0) === 43) {
    index = 1;
  }
  let whole = 0;
  let foundDigit = false;
  while (index < value.length) {
    const code = value.charCodeAt(index);
    if (code < 48 || code > 57) break;
    foundDigit = true;
    whole = whole * 10 + code - 48;
    index += 1;
  }
  let fraction = 0;
  let fractionScale = 0.1;
  if (index < value.length && value.charCodeAt(index) === 46) {
    index += 1;
    while (index < value.length) {
      const code = value.charCodeAt(index);
      if (code < 48 || code > 57) break;
      foundDigit = true;
      fraction = fraction + (code - 48) * fractionScale;
      fractionScale = fractionScale * 0.1;
      index += 1;
    }
  }
  if (!foundDigit) return null;
  if (sign < 0) return 0;
  let amount = whole + fraction;
  if (index < value.length && value.charCodeAt(index) === 37 && index + 1 === value.length) {
    if (whole >= 100) return 1;
    amount = amount * 0.01;
  } else if (index !== value.length) {
    return null;
  } else if (whole >= 1) {
    return 1;
  }
  return amount;
}

function functionBody(raw: string, name: string): string | null {
  const value = trim(raw);
  if (!startsWithIgnoreCase(value, 0, name + "(")) return null;
  const open = value.indexOf("(");
  const close = value.lastIndexOf(")");
  if (open < 0 || close !== value.length - 1) return null;
  return trim(value.slice(open + 1, close));
}

export function parseHexColor(raw: string): ParsedColorValue | null {
  const value = trim(raw);
  if (value.length < 4 || value.charCodeAt(0) !== 35) return null;
  if (value.length === 4 || value.length === 5) {
    const r = parseHexDigit(value.charCodeAt(1));
    const g = parseHexDigit(value.charCodeAt(2));
    const b = parseHexDigit(value.charCodeAt(3));
    const a = value.length === 5 ? parseHexDigit(value.charCodeAt(4)) : 15;
    if (r < 0 || g < 0 || b < 0 || a < 0) return null;
    const rr = r * 17;
    const gg = g * 17;
    const bb = b * 17;
    const alphaByte = a * 17;
    const aa = alphaByte * 0.00392156862745098;
    return makeColor(rr, gg, bb, aa, colorTextFromAlphaByte(rr, gg, bb, alphaByte));
  }
  if (value.length === 7 || value.length === 9) {
    const rHi = parseHexDigit(value.charCodeAt(1));
    const rLo = parseHexDigit(value.charCodeAt(2));
    const gHi = parseHexDigit(value.charCodeAt(3));
    const gLo = parseHexDigit(value.charCodeAt(4));
    const bHi = parseHexDigit(value.charCodeAt(5));
    const bLo = parseHexDigit(value.charCodeAt(6));
    if (rHi < 0 || rLo < 0 || gHi < 0 || gLo < 0 || bHi < 0 || bLo < 0) return null;
    const rr = rHi * 16 + rLo;
    const gg = gHi * 16 + gLo;
    const bb = bHi * 16 + bLo;
    let aa = 1;
    let alphaByte = 255;
    if (value.length === 9) {
      const aHi = parseHexDigit(value.charCodeAt(7));
      const aLo = parseHexDigit(value.charCodeAt(8));
      if (aHi < 0 || aLo < 0) return null;
      alphaByte = aHi * 16 + aLo;
      aa = alphaByte * 0.00392156862745098;
    }
    return makeColor(rr, gg, bb, aa, colorTextFromAlphaByte(rr, gg, bb, alphaByte));
  }
  return null;
}

export function parseNamedColor(raw: string): ParsedColorValue | null {
  const value = lower(trim(raw));
  if (value === "transparent") {
    return makeColor(0, 0, 0, 0, "transparent");
  }
  if (value === "currentcolor") {
    return makeColor(0, 0, 0, 1, "currentcolor");
  }
  const named = findNamedColor(value);
  if (named !== undefined) {
    return makeColor(named.r, named.g, named.b, 1, colorTextFromRgba(named.r, named.g, named.b, 1));
  }
  if (isSystemColorName(value)) {
    return makeColor(0, 0, 0, 1, value);
  }
  return null;
}

export function parseRgbColor(raw: string): ParsedColorValue | null {
  let body = functionBody(raw, "rgb");
  if (body === null) body = functionBody(raw, "rgba");
  if (body === null) return null;
  const slashParts = splitTopLevel(body, 47);
  const bodyBeforeSlash = slashParts.length > 1 ? slashParts[0]! : body;
  const comma = splitTopLevel(bodyBeforeSlash, 44);
  const parts: string[] = comma.length > 1 ? comma : splitSpaceTopLevel(bodyBeforeSlash);
  let alpha = 1;
  let alphaRaw = "";
  if (comma.length > 1) {
    if (parts.length < 3) return null;
    if (parts.length > 3) {
      alphaRaw = parts[3]!;
      const parsedAlpha = parseAlpha(alphaRaw);
      if (parsedAlpha === null) return null;
      alpha = parsedAlpha;
    }
  } else if (slashParts.length > 1) {
    alphaRaw = slashParts[1]!;
    const parsedAlpha = parseAlpha(alphaRaw);
    if (parsedAlpha === null) return null;
    alpha = parsedAlpha;
  }
  if (parts.length < 3) return null;
  const r = parseNumberOrPercent(parts[0]!, 255);
  const g = parseNumberOrPercent(parts[1]!, 255);
  const b = parseNumberOrPercent(parts[2]!, 255);
  if (r === null || g === null || b === null) return null;
  const rr = roundChannel(r);
  const gg = roundChannel(g);
  const bb = roundChannel(b);
  const alphaByte = alphaRaw.length === 0 ? 255 : alphaByteFromRaw(alphaRaw);
  const text = alphaByte === null
    ? colorTextFromRgba(rr, gg, bb, alpha)
    : colorTextFromAlphaByte(rr, gg, bb, alphaByte);
  return makeColor(rr, gg, bb, alpha, text);
}

// Uma funcao de cor com tres canais: o espaco dela, o que vale 100% em cada canal e os nomes que a sintaxe relativa da aos canais.
interface ColorSyntax { space: number; whole: number[]; names: string[]; divide: number }
function colorSyntax(name: string): ColorSyntax | undefined {
  if (name === "rgb" || name === "rgba") return { space: SPACE_RGB, whole: [255, 255, 255], names: ["r", "g", "b"], divide: 255 };
  if (name === "hsl" || name === "hsla") return { space: SPACE_HSL, whole: [0, 100, 100], names: ["h", "s", "l"], divide: 1 };
  if (name === "hwb") return { space: SPACE_HWB, whole: [0, 100, 100], names: ["h", "w", "b"], divide: 1 };
  if (name === "lab") return { space: SPACE_LAB, whole: [100, 125, 125], names: ["l", "a", "b"], divide: 1 };
  if (name === "lch") return { space: SPACE_LCH, whole: [100, 150, 0], names: ["l", "c", "h"], divide: 1 };
  if (name === "oklab") return { space: SPACE_OKLAB, whole: [1, 0.4, 0.4], names: ["l", "a", "b"], divide: 1 };
  if (name === "oklch") return { space: SPACE_OKLCH, whole: [1, 0.4, 0], names: ["l", "c", "h"], divide: 1 };
  return undefined;
}
// Os espacos que `color()` e `color-mix()` sabem dizer; -1 = nenhum.
function spaceNamed(name: string): number {
  if (name === "srgb") return SPACE_RGB;
  if (name === "srgb-linear") return SPACE_LINEAR;
  if (name === "display-p3") return SPACE_P3;
  if (name === "a98-rgb") return SPACE_A98;
  if (name === "prophoto-rgb") return SPACE_PROPHOTO;
  if (name === "rec2020") return SPACE_REC2020;
  if (name === "xyz" || name === "xyz-d65") return SPACE_XYZ;
  return name === "xyz-d50" ? SPACE_XYZ50 : -1;
}

function parseAngleDegrees(text: string): number | null {
  const units: [string, number][] = [["deg", 1], ["grad", 0.9], ["rad", 180 / Math.PI], ["turn", 360]];
  for (const [unit, scale] of units) {
    if (!text.endsWith(unit)) continue;
    const n = parseNumber(text.slice(0, text.length - unit.length));
    if (n !== null) return n * scale;
  }
  return parseNumber(text);
}

// Um canal. NaN = `none`. ORIGIN: os canais da cor de `from`, na escala da funcao, com a opacidade no fim.
function parseChannel(raw: string, whole: number, angle: boolean, names: string[], origin: number[]): number | null {
  const text = lower(trim(raw));
  if (text === "none") return NaN;
  if (origin.length > 0) {
    const at = names.indexOf(text);
    if (at >= 0) return origin[at]!;
  }
  if (text.indexOf("(") > 0) {
    const math = parseMathNumber(withChannels(text, names, origin));
    return math === null ? null : math.value;
  }
  if (angle) return parseAngleDegrees(text);
  if (!text.endsWith("%")) return parseNumber(text);
  const part = parseNumber(text.slice(0, text.length - 1));
  return part === null ? null : part * whole / 100;
}
// `calc(l + 0.1)` com o valor de cada nome no lugar dele.
function withChannels(text: string, names: string[], origin: number[]): string {
  if (origin.length === 0) return text;
  let out = "", word = "";
  for (let i = 0; i <= text.length; i++) {
    const c = i < text.length ? text.charCodeAt(i) : 32, letter = c >= 97 && c <= 122;
    if (letter) { word += text.charAt(i); continue; }
    if (word !== "") { const at = names.indexOf(word), n = at < 0 ? 0 : origin[at]!; out += at < 0 ? word : "(" + (Number.isNaN(n) ? 0 : n).toFixed(9) + ")"; word = ""; }
    if (i < text.length) out += text.charAt(i);
  }
  return out;
}

const NO_ORIGIN: number[] = [];
function parseSpaceColor(raw: string): ParsedColorValue | null {
  const value = trim(raw), open = value.indexOf("(");
  if (open <= 0 || !value.endsWith(")")) return null;
  const name = lower(value.slice(0, open)), general = name === "color";
  let body = trim(value.slice(open + 1, value.length - 1)), syntax = colorSyntax(name), from: ParsedColorValue | null = null;
  if (startsWithIgnoreCase(body, 0, "from ")) {
    body = trim(body.slice(5));
    const first = splitSpaceTopLevel(body)[0] ?? "";
    from = parseColor(first);
    if (from === null) return null;
    body = trim(body.slice(first.length));
  }
  const halves = splitTopLevel(body, 47), commas = general ? [] : splitTopLevel(body, 44);
  let parts = splitSpaceTopLevel(halves[0]!), alphaText = halves.length > 1 ? halves[1]! : "";
  if (commas.length > 1) {
    if (from !== null || (name !== "hsl" && name !== "hsla" && name !== "rgb" && name !== "rgba") || commas.length > 4 || halves.length > 1) return null;
    alphaText = commas[3] ?? "";
    parts = commas.slice(0, 3);
  }
  if (general) {
    const space = spaceNamed(lower(parts[0] ?? ""));
    if (space < 0) return null;
    syntax = { space, whole: [1, 1, 1], names: space === SPACE_XYZ || space === SPACE_XYZ50 ? ["x", "y", "z"] : ["r", "g", "b"], divide: 1 };
    parts = parts.slice(1);
  }
  if (syntax === undefined || parts.length !== 3 || halves.length > 2) return null;
  const { space, whole, divide } = syntax, names = [...syntax.names, "alpha"];
  let origin = NO_ORIGIN;
  if (from !== null) {
    const o = convertColor(SPACE_RGB, space, [from.r / 255, from.g / 255, from.b / 255]);
    origin = [o[0]! * divide, o[1]! * divide, o[2]! * divide, from.a];
  }
  const channels: number[] = [], hue = hueChannel(space);
  for (let i = 0; i < 3; i++) {
    const n = parseChannel(parts[i]!, whole[i]!, i === hue, names, origin);
    if (n === null) return null;
    channels.push(Number.isNaN(n) ? 0 : n / divide);
  }
  if (space >= SPACE_LAB && space <= SPACE_OKLCH) channels[0] = clamp(channels[0]!, 0, whole[0]!);
  if (space === SPACE_HSL || space === SPACE_LCH || space === SPACE_OKLCH) channels[1] = Math.max(0, channels[1]!);
  let alpha = from === null ? 1 : from.a;
  if (alphaText !== "") {
    const read = from !== null || alphaText.indexOf("(") > 0 || lower(trim(alphaText)) === "none" ? parseChannel(alphaText, 1, false, names, origin) : parseAlpha(alphaText);
    if (read === null) return null;
    alpha = Number.isNaN(read) ? 0 : normalizeUnitNumber(read);
  }
  return fromUnit(convertColor(space, SPACE_RGB, channels), alpha);
}
function fromUnit(v: number[], alpha: number): ParsedColorValue {
  const r = roundChannel(v[0]! * 255), g = roundChannel(v[1]! * 255), b = roundChannel(v[2]! * 255);
  return makeColor(r, g, b, alpha, colorTextFromRgba(r, g, b, alpha));
}

function parseDeviceCmyk(raw: string): ParsedColorValue | null {
  const body = functionBody(raw, "device-cmyk");
  if (body === null) return null;
  const slashParts = splitTopLevel(body, 47);
  const parts = splitSpaceTopLevel(slashParts[0]!);
  if (parts.length < 4) return null;
  let alpha = 1;
  if (slashParts.length > 1) {
    const parsedAlpha = parseAlpha(slashParts[1]!);
    if (parsedAlpha === null) return null;
    alpha = parsedAlpha;
  }
  const c = parseNumberOrPercent(parts[0]!, 1);
  const m = parseNumberOrPercent(parts[1]!, 1);
  const y = parseNumberOrPercent(parts[2]!, 1);
  const k = parseNumberOrPercent(parts[3]!, 1);
  if (c === null || m === null || y === null || k === null) return null;
  const kk = normalizeUnitNumber(k);
  return makeColor(
    roundChannel(255 * (1 - normalizeUnitNumber(c)) * (1 - kk)),
    roundChannel(255 * (1 - normalizeUnitNumber(m)) * (1 - kk)),
    roundChannel(255 * (1 - normalizeUnitNumber(y)) * (1 - kk)),
    alpha,
    trim(raw),
  );
}

// `color-mix(in <espaco> [<qual> hue], a p%, b q%)`: cada canal entre as duas cores, com a opacidade pesando (Color 5 §3).
interface MixPart { color: ParsedColorValue; percent: number }
function parseMixPart(raw: string): MixPart | null {
  const parts = splitSpaceTopLevel(trim(raw));
  if (parts.length === 0 || parts.length > 2) return null;
  let percent = -1, text = parts[0]!;
  if (parts.length === 2) {
    const first = text.endsWith("%"), part = first ? text : parts[1]!;
    if (first) text = parts[1]!;
    const n = part.endsWith("%") ? parseNumber(part.slice(0, part.length - 1)) : null;
    if (n === null || n < 0 || n > 100) return null;
    percent = n;
  }
  const color = parseColor(text);
  return color === null ? null : { color, percent };
}
function mixSpace(name: string): number {
  const syntax = name.startsWith("rgb") ? undefined : colorSyntax(name);
  return syntax !== undefined ? syntax.space : spaceNamed(name);
}
// Os canais de uma cor para misturar. NaN = um angulo que nao diz nada, de uma cor sem croma.
function mixChannels(color: ParsedColorValue, space: number): number[] {
  const v = convertColor(SPACE_RGB, space, [color.r / 255, color.g / 255, color.b / 255]), hue = hueChannel(space);
  const chroma = space === SPACE_HWB ? 100 - v[1]! - v[2]! : v[1]!, least = space === SPACE_OKLCH ? 0.000004 : space === SPACE_LCH ? 0.0015 : 0.001;
  if (hue >= 0 && chroma <= least) v[hue] = NaN;
  return v;
}
function mixHue(a: number, b: number, weight: number, way: string): number {
  if (Number.isNaN(a)) return Number.isNaN(b) ? 0 : b;
  if (Number.isNaN(b)) return a;
  let step = b - a;
  if (way === "longer") { if (step > 0 && step < 180) step -= 360; else if (step > -180 && step <= 0) step += 360; }
  else if (way === "increasing") { if (step < 0) step += 360; }
  else if (way === "decreasing") { if (step > 0) step -= 360; }
  else if (step > 180) step -= 360;
  else if (step < -180) step += 360;
  return a + step * weight;
}
function parseColorMix(raw: string): ParsedColorValue | null {
  const body = functionBody(raw, "color-mix");
  if (body === null || !startsWithIgnoreCase(body, 0, "in ")) return null;
  const parts = splitTopLevel(body, 44);
  if (parts.length !== 3) return null;
  const method = splitSpaceTopLevel(lower(trim(parts[0]!))), space = mixSpace(method[1] ?? "");
  if (space < 0 || (method.length !== 2 && (method.length !== 4 || method[3] !== "hue" || hueChannel(space) < 0))) return null;
  const left = parseMixPart(parts[1]!), right = parseMixPart(parts[2]!);
  if (left === null || right === null) return null;
  const p = left.percent >= 0 ? left.percent : right.percent >= 0 ? 100 - right.percent : 50, q = right.percent >= 0 ? right.percent : 100 - p, total = p + q;
  if (total <= 0) return makeColor(0, 0, 0, 0, "transparent");
  const weight = q / total, a = mixChannels(left.color, space), b = mixChannels(right.color, space), alpha = left.color.a * (1 - weight) + right.color.a * weight, hue = hueChannel(space);
  const out: number[] = [];
  for (let i = 0; i < 3; i++) {
    if (i === hue) out.push(mixHue(a[i]!, b[i]!, weight, method[2] ?? "shorter"));
    else out.push(alpha <= 0 ? 0 : (a[i]! * left.color.a * (1 - weight) + b[i]! * right.color.a * weight) / alpha);
  }
  return fromUnit(convertColor(space, SPACE_RGB, out), alpha * Math.min(1, total / 100));
}

function parseLightDark(raw: string): ParsedColorValue | null {
  const body = functionBody(raw, "light-dark");
  if (body === null) return null;
  const parts = splitTopLevel(body, 44);
  if (parts.length < 2) return null;
  const light = parseColor(parts[0]!);
  if (light === null) return null;
  return makeColor(light.r, light.g, light.b, light.a, trim(raw));
}

function parseContrastColor(raw: string): ParsedColorValue | null {
  const body = functionBody(raw, "contrast-color");
  if (body === null) return null;
  const base = parseColor(body);
  if (base === null) return null;
  const luminance = (base.r * 0.2126 + base.g * 0.7152 + base.b * 0.0722) / 255;
  return luminance > 0.5
    ? makeColor(0, 0, 0, 1, trim(raw))
    : makeColor(255, 255, 255, 1, trim(raw));
}

export function parseColor(rawValue: string): ParsedColorValue | null {
  const value = trim(rawValue);
  const hex = parseHexColor(value);
  if (hex) return hex;
  const rgb = parseRgbColor(value);
  if (rgb) return rgb;
  const spaced = parseSpaceColor(value);
  if (spaced) return spaced;
  const mix = parseColorMix(value);
  if (mix) return mix;
  const lightDark = parseLightDark(value);
  if (lightDark) return lightDark;
  const contrast = parseContrastColor(value);
  if (contrast) return contrast;
  const cmyk = parseDeviceCmyk(value);
  if (cmyk) return cmyk;
  return parseNamedColor(value);
}
