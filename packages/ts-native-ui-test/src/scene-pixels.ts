// O quadro de uma cena em pixels, e o que se pergunta a ele: cada pergunta devolve "" ou o que esta errado.
import "native:string";

export class PixelColor {
  r: number;
  g: number;
  b: number;
  a: number;
  valid: boolean;

  constructor(r: number, g: number, b: number, a: number, valid: boolean) {
    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;
    this.valid = valid;
  }
}

export function pixelHexDigit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

// Espelha `NtuiRuntime.parseColor` (hex 3/4/6/8 digitos, transparent/white/black); o resto cai no fallback.
export function pixelParseColor(text: string, fallback: PixelColor): PixelColor {
  let start = 0;
  let end = text.length;
  while (start < end && (text.charCodeAt(start) <= 32)) start += 1;
  while (end > start && (text.charCodeAt(end - 1) <= 32)) end -= 1;
  const s = text.substring(start, end);
  if (s === "transparent") return new PixelColor(0, 0, 0, 0, true);
  if (s === "white") return new PixelColor(255, 255, 255, 255, true);
  if (s === "black") return new PixelColor(0, 0, 0, 255, true);
  if (s.length === 0 || s.charCodeAt(0) !== 35) return fallback;
  const n = s.length - 1;
  let r = -1;
  let g = -1;
  let b = -1;
  let a = 255;
  if (n === 3 || n === 4) {
    r = pixelHexDigit(s.charCodeAt(1));
    g = pixelHexDigit(s.charCodeAt(2));
    b = pixelHexDigit(s.charCodeAt(3));
    if (r >= 0) r = r * 17;
    if (g >= 0) g = g * 17;
    if (b >= 0) b = b * 17;
    if (n === 4) {
      a = pixelHexDigit(s.charCodeAt(4));
      if (a >= 0) a = a * 17;
    }
  } else if (n === 6 || n === 8) {
    r = pixelPair(s, 1);
    g = pixelPair(s, 3);
    b = pixelPair(s, 5);
    if (n === 8) a = pixelPair(s, 7);
  }
  if (r < 0 || g < 0 || b < 0 || a < 0) return fallback;
  return new PixelColor(r, g, b, a, true);
}

// Cor de fundo do quadro vazio.
const PIXEL_CLEAR_R = 16 / 255, PIXEL_CLEAR_G = 19 / 255, PIXEL_CLEAR_B = 23 / 255;
const PIXEL_DIGITS = "0123456789abcdef";
function pixelHexByte(v: number): string { return PIXEL_DIGITS.charAt((v >> 4) & 15) + PIXEL_DIGITS.charAt(v & 15); }

export class PixelImage {
  width: number;
  height: number;
  // RGBA, 8 bits por canal, linha a linha, origem no canto superior esquerdo
  data: Uint8Array;

  constructor(width: number, height: number, data: Uint8Array) {
    this.width = width;
    this.height = height;
    this.data = data;
  }

  channel(x: number, y: number, c: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.data[(y * this.width + x) * 4 + c] ?? 0;
  }

  // "#rrggbbaa" do pixel
  hex(x: number, y: number): string {
    return "#" + pixelHexByte(this.channel(x, y, 0)) + pixelHexByte(this.channel(x, y, 1)) + pixelHexByte(this.channel(x, y, 2)) + pixelHexByte(this.channel(x, y, 3));
  }
}
export class PixelFrame {
  image: PixelImage;
  constructor(image: PixelImage) { this.image = image; }
}

export class PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;

  constructor(x: number, y: number, width: number, height: number) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }
}

export class PixelPoint {
  x: number;
  y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
}

function pixelDistance(image: PixelImage, x: number, y: number, expected: PixelColor): number {
  let worst = Math.abs(image.channel(x, y, 0) - expected.r);
  worst = Math.max(worst, Math.abs(image.channel(x, y, 1) - expected.g));
  worst = Math.max(worst, Math.abs(image.channel(x, y, 2) - expected.b));
  worst = Math.max(worst, Math.abs(image.channel(x, y, 3) - expected.a));
  return worst;
}

function pixelRequireColor(text: string): PixelColor {
  const parsed = pixelParseColor(text, new PixelColor(0, 0, 0, 0, false));
  if (!parsed.valid) throw new Error("[ts-native-ui-test] cor invalida em asserção de pixel: " + text);
  return parsed;
}

function pixelDescribe(rect: PixelRect): string {
  return "(" + rect.x + "," + rect.y + " " + rect.width + "x" + rect.height + ")";
}

// Pixel fisico (x, y) tem a cor `expected` (hex) com tolerancia por canal.
export function pixelColorMismatch(image: PixelImage, x: number, y: number, expected: string, tolerance: number): string {
  const want = pixelRequireColor(expected);
  const worst = pixelDistance(image, x, y, want);
  if (worst <= tolerance) return "";
  return "pixel (" + x + "," + y + ") = " + image.hex(x, y) + ", esperado " + expected + " (tolerancia " + tolerance + ", diferenca " + worst + ")";
}

function pixelAverage(image: PixelImage, rect: PixelRect): PixelColor {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(image.width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(image.height, Math.ceil(rect.y + rect.height));
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      r += image.channel(x, y, 0);
      g += image.channel(x, y, 1);
      b += image.channel(x, y, 2);
      a += image.channel(x, y, 3);
      n += 1;
    }
  }
  if (n === 0) return new PixelColor(0, 0, 0, 0, false);
  return new PixelColor(Math.round(r / n), Math.round(g / n), Math.round(b / n), Math.round(a / n), true);
}

export function pixelAverageHex(image: PixelImage, rect: PixelRect): string {
  const c = pixelAverage(image, rect);
  return "#" + pixelHexByte(c.r) + pixelHexByte(c.g) + pixelHexByte(c.b) + pixelHexByte(c.a);
}

export function pixelAverageMismatch(image: PixelImage, rect: PixelRect, expected: string, tolerance: number): string {
  const want = pixelRequireColor(expected);
  const got = pixelAverage(image, rect);
  if (!got.valid) return "regiao " + pixelDescribe(rect) + " fora do quadro";
  const worst = Math.max(Math.max(Math.abs(got.r - want.r), Math.abs(got.g - want.g)), Math.max(Math.abs(got.b - want.b), Math.abs(got.a - want.a)));
  if (worst <= tolerance) return "";
  return "cor media de " + pixelDescribe(rect) + " = " + pixelAverageHex(image, rect) + ", esperado " + expected + " (tolerancia " + tolerance + ")";
}

// A regiao tem ao menos um pixel diferente do fundo do host: o elemento pintou alguma coisa na sua caixa.
export function pixelPaintedMismatch(image: PixelImage, rect: PixelRect): string {
  const clearR = Math.round(PIXEL_CLEAR_R * 255);
  const clearG = Math.round(PIXEL_CLEAR_G * 255);
  const clearB = Math.round(PIXEL_CLEAR_B * 255);
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(image.width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(image.height, Math.ceil(rect.y + rect.height));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (image.channel(x, y, 0) !== clearR || image.channel(x, y, 1) !== clearG || image.channel(x, y, 2) !== clearB) return "";
    }
  }
  return "nada foi pintado em " + pixelDescribe(rect) + ": todo pixel e a cor de fundo do host";
}

// Contrario de `pixelPaintedMismatch`: "" quando TODO pixel da caixa e a cor de fundo do host (linha logo abaixo da linha de base do texto).
export function pixelBlankMismatch(image: PixelImage, rect: PixelRect): string {
  if (pixelPaintedMismatch(image, rect).length > 0) return "";
  return "ha pixel pintado em " + pixelDescribe(rect) + ", esperado so a cor de fundo do host";
}

function pixelLerp(a: PixelColor, b: PixelColor, t: number): PixelColor {
  return new PixelColor(
    Math.round(a.r + (b.r - a.r) * t),
    Math.round(a.g + (b.g - a.g) * t),
    Math.round(a.b + (b.b - a.b) * t),
    Math.round(a.a + (b.a - a.a) * t),
    true,
  );
}

// Gradiente linear de `from` a `to` ao longo de `axis` ("x" ou "y"): amostra o meio da faixa em 5 posicoes (de 10% a 90%)
// e exige que cada uma fique na reta entre as duas cores, dentro da tolerancia. Gradiente chapado falha na primeira.
export function pixelGradientMismatch(image: PixelImage, rect: PixelRect, from: string, to: string, axis: string, tolerance: number): string {
  const a = pixelRequireColor(from);
  const b = pixelRequireColor(to);
  const horizontal = axis !== "y";
  for (let step = 0; step < 5; step++) {
    const t = 0.1 + step * 0.2;
    const px = horizontal ? Math.floor(rect.x + rect.width * t) : Math.floor(rect.x + rect.width / 2);
    const py = horizontal ? Math.floor(rect.y + rect.height / 2) : Math.floor(rect.y + rect.height * t);
    const expected = pixelLerp(a, b, t);
    const worst = pixelDistance(image, px, py, expected);
    if (worst > tolerance) {
      return "gradiente " + from + " -> " + to + " no eixo " + axis + ": em t=" + Math.round(t * 10) / 10 + " o pixel (" + px + "," + py + ") = " +
        image.hex(px, py) + ", esperado perto de #" + pixelHexByte(expected.r) + pixelHexByte(expected.g) + pixelHexByte(expected.b) +
        pixelHexByte(expected.a) + " (tolerancia " + tolerance + ")";
    }
  }
  return "";
}

// Caixa transformada: `quad` sao os 4 cantos (fisicos) em ordem; dentro dele (centroide e 4 pontos a 70% do caminho aos
// cantos) o pixel tem `color`; fora (cada canto a 125% do centroide) nao tem.
export function pixelQuadMismatch(image: PixelImage, quad: PixelPoint[], color: string, tolerance: number): string {
  if (quad.length !== 4) return "o quadrilatero precisa de 4 pontos";
  const want = pixelRequireColor(color);
  let cx = 0;
  let cy = 0;
  for (const p of quad) {
    cx += p.x / 4;
    cy += p.y / 4;
  }
  const inside = Math.round(cx);
  const insideY = Math.round(cy);
  if (pixelDistance(image, inside, insideY, want) > tolerance) {
    return "centro do quadrilatero (" + inside + "," + insideY + ") = " + image.hex(inside, insideY) + ", esperado " + color;
  }
  for (const p of quad) {
    const ix = Math.round(cx + (p.x - cx) * 0.7);
    const iy = Math.round(cy + (p.y - cy) * 0.7);
    if (pixelDistance(image, ix, iy, want) > tolerance) {
      return "dentro do quadrilatero (" + ix + "," + iy + ") = " + image.hex(ix, iy) + ", esperado " + color + ": a caixa nao ocupa o quadrilatero previsto";
    }
    const ox = Math.round(cx + (p.x - cx) * 1.25);
    const oy = Math.round(cy + (p.y - cy) * 1.25);
    if (pixelDistance(image, ox, oy, want) <= tolerance) {
      return "fora do quadrilatero (" + ox + "," + oy + ") ainda e " + color + ": a caixa vaza do quadrilatero previsto";
    }
  }
  return "";
}

// A regiao e igual (por canal, com tolerancia) a mesma regiao de `reference`.
export function pixelImageMismatch(image: PixelImage, reference: PixelImage, rect: PixelRect, tolerance: number): string {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(image.width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(image.height, Math.ceil(rect.y + rect.height));
  let bad = 0;
  let first = "";
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      let worst = 0;
      for (let c = 0; c < 4; c++) worst = Math.max(worst, Math.abs(image.channel(x, y, c) - reference.channel(x, y, c)));
      if (worst > tolerance) {
        bad += 1;
        if (first.length === 0) first = "(" + x + "," + y + ") " + image.hex(x, y) + " x referencia " + reference.hex(x, y);
      }
    }
  }
  if (bad === 0) return "";
  return bad + " pixels diferem da referencia em " + pixelDescribe(rect) + "; primeiro " + first;
}

// ---------------------------------------------------------------------------------------------------------------------

function pixelPair(s: string, at: number): number {
  const hi = pixelHexDigit(s.charCodeAt(at));
  const lo = pixelHexDigit(s.charCodeAt(at + 1));
  if (hi < 0 || lo < 0) return -1;
  return hi * 16 + lo;
}
