// Rasterizador de glifos TrueType (cobertura por AREA EXATA com acumulacao de area assinada, o mesmo metodo do
// stb_truetype v2 e do font-rs): sem hinting, sem subpixel, origem do glifo num pixel inteiro. Roda no Bun, em
// tempo de COMPILACAO (provider) e nos scripts; o motor nativo so le os bytes que ele produz.
import type { GlyphOutline } from "./ttf-reader";

export type GlyphBitmap = {
  /** deslocamento da caixa de tinta a partir da origem da pena (x para a direita, y para BAIXO: topo = negativo) */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly width: number;
  readonly height: number;
  /** A8, `width * height` bytes, linha de cima primeiro */
  readonly pixels: Uint8Array;
};

type Polyline = { xs: number[]; ys: number[] };

// Achata cada contorno quadratico em segmentos de reta, em pixels, y para baixo (baseline = 0).
function flatten(outline: GlyphOutline, scale: number): Polyline[] {
  const lines: Polyline[] = [];
  for (const contour of outline.contours) {
    const n = contour.x.length;
    if (n < 2) continue;
    const px = (i: number): number => contour.x[i % n]! * scale;
    const py = (i: number): number => -contour.y[i % n]! * scale;
    const isOn = (i: number): boolean => contour.on[i % n]!;
    // ponto de partida: um ponto na curva; se todos forem de controle, o meio do primeiro par
    let start = -1;
    for (let i = 0; i < n; i += 1) {
      if (isOn(i)) {
        start = i;
        break;
      }
    }
    const xs: number[] = [];
    const ys: number[] = [];
    let curX = 0;
    let curY = 0;
    let first = 0;
    if (start >= 0) {
      curX = px(start);
      curY = py(start);
      first = start + 1;
    } else {
      curX = (px(0) + px(1)) / 2;
      curY = (py(0) + py(1)) / 2;
      first = 1;
    }
    xs.push(curX);
    ys.push(curY);
    const count = start >= 0 ? n - 1 : n;
    let i = 0;
    while (i < count) {
      const idx = first + i;
      if (isOn(idx)) {
        curX = px(idx);
        curY = py(idx);
        xs.push(curX);
        ys.push(curY);
        i += 1;
        continue;
      }
      // ponto de controle: o destino e o proximo ponto na curva ou o meio ate o proximo controle
      const cx = px(idx);
      const cy = py(idx);
      let ex: number;
      let ey: number;
      if (i + 1 < count && !isOn(idx + 1)) {
        ex = (cx + px(idx + 1)) / 2;
        ey = (cy + py(idx + 1)) / 2;
        i += 1;
      } else if (i + 1 < count) {
        ex = px(idx + 1);
        ey = py(idx + 1);
        i += 2;
      } else {
        // ultimo controle fecha no ponto de partida
        ex = xs[0]!;
        ey = ys[0]!;
        i += 1;
      }
      const steps = Math.max(2, Math.min(24, Math.ceil(Math.sqrt(Math.hypot(curX - 2 * cx + ex, curY - 2 * cy + ey)) * 1.6)));
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        const u = 1 - t;
        xs.push(u * u * curX + 2 * u * t * cx + t * t * ex);
        ys.push(u * u * curY + 2 * u * t * cy + t * t * ey);
      }
      curX = ex;
      curY = ey;
    }
    xs.push(xs[0]!);
    ys.push(ys[0]!);
    lines.push({ xs, ys });
  }
  return lines;
}

function drawLine(acc: Float32Array, stride: number, height: number, x0in: number, y0in: number, x1in: number, y1in: number): void {
  if (y0in === y1in) return;
  let dir = 1;
  let ax = x0in;
  let ay = y0in;
  let bx = x1in;
  let by = y1in;
  if (y0in > y1in) {
    dir = -1;
    ax = x1in;
    ay = y1in;
    bx = x0in;
    by = y0in;
  }
  const dxdy = (bx - ax) / (by - ay);
  let x = ax;
  let yStart = Math.floor(ay);
  if (ay < 0) {
    x -= ay * dxdy;
    yStart = 0;
  }
  const yEnd = Math.min(height, Math.ceil(by));
  for (let y = yStart; y < yEnd; y += 1) {
    const row = y * stride;
    const dy = Math.min(y + 1, by) - Math.max(y, ay);
    const xnext = x + dxdy * dy;
    const d = dy * dir;
    const lo = Math.min(x, xnext);
    const hi = Math.max(x, xnext);
    const loFloor = Math.floor(lo);
    const loI = loFloor;
    const hiCeil = Math.ceil(hi);
    const hiI = hiCeil;
    if (hiI <= loI + 1) {
      const xmf = 0.5 * (x + xnext) - loFloor;
      acc[row + loI] += d - d * xmf;
      acc[row + loI + 1] += d * xmf;
    } else {
      const s = 1 / (hi - lo);
      const x0f = lo - loFloor;
      const a0 = 0.5 * s * (1 - x0f) * (1 - x0f);
      const x1f = hi - hiCeil + 1;
      const am = 0.5 * s * x1f * x1f;
      acc[row + loI] += d * a0;
      if (hiI === loI + 2) {
        acc[row + loI + 1] += d * (1 - a0 - am);
      } else {
        const a1 = s * (1.5 - x0f);
        acc[row + loI + 1] += d * (a1 - a0);
        for (let xi = loI + 2; xi < hiI - 1; xi += 1) acc[row + xi] += d * s;
        const a2 = a1 + (hiI - loI - 3) * s;
        acc[row + hiI - 1] += d * (1 - a2 - am);
      }
      acc[row + hiI] += d * am;
    }
    x = xnext;
  }
}

/** Rasteriza o glifo na escala `scale` (px por unidade de fonte). `null` = sem tinta (espaco). */
export function rasterizeGlyph(outline: GlyphOutline, scale: number): GlyphBitmap | null {
  const polylines = flatten(outline, scale);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const line of polylines) {
    for (let i = 0; i < line.xs.length; i += 1) {
      minX = Math.min(minX, line.xs[i]!);
      maxX = Math.max(maxX, line.xs[i]!);
      minY = Math.min(minY, line.ys[i]!);
      maxY = Math.max(maxY, line.ys[i]!);
    }
  }
  if (!Number.isFinite(minX)) return null;
  // 1 px de folga em volta da caixa da tinta (cobertura parcial + amostragem linear do atlas)
  const originX = Math.floor(minX) - 1;
  const originY = Math.floor(minY) - 1;
  const width = Math.ceil(maxX) + 1 - originX;
  const height = Math.ceil(maxY) + 1 - originY;
  if (width <= 0 || height <= 0) return null;
  const stride = width + 2;
  const acc = new Float32Array(stride * height + 2);
  for (const line of polylines) {
    for (let i = 0; i + 1 < line.xs.length; i += 1) {
      drawLine(acc, stride, height, line.xs[i]! - originX, line.ys[i]! - originY, line.xs[i + 1]! - originX, line.ys[i + 1]! - originY);
    }
  }
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    let sum = 0;
    for (let x = 0; x < width; x += 1) {
      sum += acc[y * stride + x]!;
      const coverage = Math.min(1, Math.abs(sum));
      pixels[y * width + x] = Math.round(coverage * 255);
    }
  }
  return { offsetX: originX, offsetY: originY, width, height, pixels };
}
