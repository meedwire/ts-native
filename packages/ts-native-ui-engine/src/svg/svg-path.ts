import "native:string";
// SVG path: parser de `d` (M L H V C S Q T A Z, absolutos e relativos), conversao de arco (SVG 1.1 F.6.5) e achatamento.
// Representacao interna: so M, L, C e Z (Q sobe para cubica, H/V viram L, A vira cubicas): o resto do pipeline conhece 4 operacoes.
import {
  ntuiSvgIsSpace, ntuiSvgScanNumber, ntuiSvgScannedEnd, ntuiSvgScannedValue,
} from "./svg-style.ts";
import { svgCloseRing, svgPoint, svgRing } from "./svg-table.ts";

export const NTUI_SVG_OP_MOVE = 0;
export const NTUI_SVG_OP_LINE = 1;
export const NTUI_SVG_OP_CUBIC = 2;
export const NTUI_SVG_OP_CLOSE = 3;

/** `ops[i]` e a operacao; `pts` guarda as coordenadas em sequencia (M/L: 2, C: 6, Z: 0). */
export interface NtuiSvgPath {
  ops: number[];
  pts: number[];
}

export function ntuiSvgPathNew(): NtuiSvgPath {
  return { ops: [], pts: [] };
}

export function ntuiSvgPathMove(path: NtuiSvgPath, x: number, y: number): void {
  path.ops.push(NTUI_SVG_OP_MOVE);
  path.pts.push(x, y);
}

export function ntuiSvgPathLine(path: NtuiSvgPath, x: number, y: number): void {
  path.ops.push(NTUI_SVG_OP_LINE);
  path.pts.push(x, y);
}

export function ntuiSvgPathCubic(path: NtuiSvgPath, x1: number, y1: number, x2: number, y2: number, x: number, y: number): void {
  path.ops.push(NTUI_SVG_OP_CUBIC);
  path.pts.push(x1, y1, x2, y2, x, y);
}

export function ntuiSvgPathClose(path: NtuiSvgPath): void {
  path.ops.push(NTUI_SVG_OP_CLOSE);
}

/**
 * Arco elíptico do ponto atual (x0, y0) ate (x, y) -> cubicas (<= 90 graus cada). `large`/`sweep` sao as flags do SVG.
 * Casos degenerados da especificacao: raio 0 vira reta; extremos iguais omitem o arco; raios pequenos demais sao ampliados.
 */
export function ntuiSvgPathArc(
  path: NtuiSvgPath, x0: number, y0: number, rxIn: number, ryIn: number, rotationDeg: number, large: boolean, sweep: boolean,
  x: number, y: number,
): void {
  if (x0 === x && y0 === y) return;
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) {
    ntuiSvgPathLine(path, x, y);
    return;
  }
  const phi = (rotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (x0 - x) / 2;
  const dy2 = (y0 - y) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p;
  const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
  let coef = den === 0 ? 0 : Math.sqrt(Math.max(0, num / den));
  if (large === sweep) coef = -coef;
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (x0 + x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y0 + y) / 2;
  const theta1 = Math.atan2((y1p - cyp) / ry, (x1p - cxp) / rx);
  const theta2 = Math.atan2((-y1p - cyp) / ry, (-x1p - cxp) / rx);
  let delta = theta2 - theta1;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  else if (sweep && delta < 0) delta += 2 * Math.PI;
  const segments = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
  const step = delta / segments;
  const k = (4 / 3) * Math.tan(step / 4);
  let a = theta1;
  for (let i = 0; i < segments; i += 1) {
    const b = a + step;
    const cosA = Math.cos(a), sinA = Math.sin(a), cosB = Math.cos(b), sinB = Math.sin(b);
    // pontos de controle no circulo unitario, depois escala (rx, ry), rotacao phi e translacao (cx, cy)
    const e1x = cosA - k * sinA, e1y = sinA + k * cosA;
    const e2x = cosB + k * sinB, e2y = sinB - k * cosB;
    const c1x = cx + cosPhi * rx * e1x - sinPhi * ry * e1y;
    const c1y = cy + sinPhi * rx * e1x + cosPhi * ry * e1y;
    const c2x = cx + cosPhi * rx * e2x - sinPhi * ry * e2y;
    const c2y = cy + sinPhi * rx * e2x + cosPhi * ry * e2y;
    // o ultimo segmento termina exatamente no ponto pedido (sem erro acumulado de ponto flutuante)
    const ex = i === segments - 1 ? x : cx + cosPhi * rx * cosB - sinPhi * ry * sinB;
    const ey = i === segments - 1 ? y : cy + sinPhi * rx * cosB + cosPhi * ry * sinB;
    ntuiSvgPathCubic(path, c1x, c1y, c2x, c2y, ex, ey);
    a = b;
  }
}

function skipSeparators(d: string, from: number): number {
  let i = from;
  while (i < d.length && (ntuiSvgIsSpace(d.charCodeAt(i)) || d.charCodeAt(i) === 44)) i += 1;
  return i;
}

function commandArity(upper: number): number {
  // M L H V C S Q T A Z
  if (upper === 77 || upper === 76 || upper === 84) return 2;
  if (upper === 72 || upper === 86) return 1;
  if (upper === 67) return 6;
  if (upper === 83 || upper === 81) return 4;
  if (upper === 65) return 7;
  if (upper === 90) return 0;
  return -1;
}

/**
 * `d` -> caminho. Segue o tratamento de erro do SVG: renderiza ate o ultimo comando valido e ignora o resto. O primeiro
 * comando precisa ser M. Flags de arco sao UM caractere (`a1 1 0 01.5.5` = flags 0 e 1, depois 0.5 e 0.5).
 */
export function ntuiSvgParsePath(d: string): NtuiSvgPath {
  const path = ntuiSvgPathNew();
  const n = d.length;
  let i = skipSeparators(d, 0);
  let cx = 0, cy = 0, sx = 0, sy = 0;
  let lastCx = 0, lastCy = 0; // ultimo ponto de controle (reflexao de S/T)
  let prevKind = 0; // 1 = cubica (C/S), 2 = quadratica (Q/T), 0 = outro
  let cmd = 0;
  let afterClose = false;
  let first = true;
  const args: number[] = [0, 0, 0, 0, 0, 0, 0];
  while (i < n) {
    const code = d.charCodeAt(i);
    const isLetter = (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
    if (isLetter) {
      cmd = code;
      i += 1;
    } else if (cmd === 0 || commandArity(cmd & 0xdf) <= 0) {
      break; // numero sem comando ou depois de Z
    } else if (cmd === 77) {
      cmd = 76; // M repetido = L
    } else if (cmd === 109) {
      cmd = 108;
    }
    const upper = cmd & 0xdf;
    const relative = cmd >= 97;
    const arity = commandArity(upper);
    if (arity < 0) break;
    if (first && upper !== 77) break;
    first = false;
    if (arity === 0) {
      if (!afterClose) ntuiSvgPathClose(path);
      afterClose = true;
      cx = sx;
      cy = sy;
      prevKind = 0;
      i = skipSeparators(d, i);
      continue;
    }
    let ok = true;
    for (let a = 0; a < arity; a += 1) {
      i = skipSeparators(d, i);
      if (upper === 65 && (a === 3 || a === 4)) {
        const flag = i < n ? d.charCodeAt(i) : 0;
        if (flag !== 48 && flag !== 49) {
          ok = false;
          break;
        }
        args[a] = flag - 48;
        i += 1;
      } else {
        if (ntuiSvgScanNumber(d, i) === 0) {
          ok = false;
          break;
        }
        args[a] = ntuiSvgScannedValue();
        i = ntuiSvgScannedEnd();
      }
    }
    if (!ok) break;
    i = skipSeparators(d, i);
    const ox = relative ? cx : 0;
    const oy = relative ? cy : 0;
    if (afterClose && upper !== 77) {
      ntuiSvgPathMove(path, sx, sy); // depois de Z o proximo subcaminho comeca no inicio do anterior
      cx = sx;
      cy = sy;
    }
    afterClose = false;
    if (upper === 77) {
      cx = (args[0] ?? 0) + ox;
      cy = (args[1] ?? 0) + oy;
      sx = cx;
      sy = cy;
      ntuiSvgPathMove(path, cx, cy);
      prevKind = 0;
    } else if (upper === 76 || upper === 72 || upper === 86) {
      const nx = upper === 72 ? (args[0] ?? 0) + ox : upper === 86 ? cx : (args[0] ?? 0) + ox;
      const ny = upper === 86 ? (args[0] ?? 0) + oy : upper === 72 ? cy : (args[1] ?? 0) + oy;
      ntuiSvgPathLine(path, nx, ny);
      cx = nx;
      cy = ny;
      prevKind = 0;
    } else if (upper === 67 || upper === 83) {
      let x1 = 0, y1 = 0, o = 0;
      if (upper === 67) {
        x1 = (args[0] ?? 0) + ox;
        y1 = (args[1] ?? 0) + oy;
        o = 2;
      } else {
        x1 = prevKind === 1 ? 2 * cx - lastCx : cx;
        y1 = prevKind === 1 ? 2 * cy - lastCy : cy;
      }
      const x2 = (args[o] ?? 0) + ox;
      const y2 = (args[o + 1] ?? 0) + oy;
      const x = (args[o + 2] ?? 0) + ox;
      const y = (args[o + 3] ?? 0) + oy;
      ntuiSvgPathCubic(path, x1, y1, x2, y2, x, y);
      lastCx = x2;
      lastCy = y2;
      cx = x;
      cy = y;
      prevKind = 1;
    } else if (upper === 81 || upper === 84) {
      let qx = 0, qy = 0, o = 0;
      if (upper === 81) {
        qx = (args[0] ?? 0) + ox;
        qy = (args[1] ?? 0) + oy;
        o = 2;
      } else {
        qx = prevKind === 2 ? 2 * cx - lastCx : cx;
        qy = prevKind === 2 ? 2 * cy - lastCy : cy;
      }
      const x = (args[o] ?? 0) + ox;
      const y = (args[o + 1] ?? 0) + oy;
      // quadratica -> cubica exata: C1 = P0 + 2/3 (Q - P0), C2 = P + 2/3 (Q - P)
      ntuiSvgPathCubic(path, cx + ((qx - cx) * 2) / 3, cy + ((qy - cy) * 2) / 3, x + ((qx - x) * 2) / 3, y + ((qy - y) * 2) / 3, x, y);
      lastCx = qx;
      lastCy = qy;
      cx = x;
      cy = y;
      prevKind = 2;
    } else if (upper === 65) {
      const x = (args[5] ?? 0) + ox;
      const y = (args[6] ?? 0) + oy;
      if (cx === x && cy === y) {
        // extremos iguais: o arco e omitido (nao e erro)
      } else {
        ntuiSvgPathArc(path, cx, cy, args[0] ?? 0, args[1] ?? 0, args[2] ?? 0, (args[3] ?? 0) === 1, (args[4] ?? 0) === 1, x, y);
      }
      cx = x;
      cy = y;
      prevKind = 0;
    }
  }
  return path;
}

// ---- achatamento --------------------------------------------------------------------------------------------------------

function flattenCubic(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, tolerance: number): void {
  const ddx = Math.max(Math.abs(x0 - 2 * x1 + x2), Math.abs(x1 - 2 * x2 + x3)), ddy = Math.max(Math.abs(y0 - 2 * y1 + y2), Math.abs(y1 - 2 * y2 + y3));
  // desvio maximo de n segmentos uniformes <= 6*dd / (8 n^2)
  const count = Math.min(200, Math.max(1, Math.ceil(Math.sqrt((0.75 * Math.sqrt(ddx * ddx + ddy * ddy)) / tolerance))));
  for (let k = 1; k <= count; k += 1) {
    const t = k / count, u = 1 - t, b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
    svgPoint(b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3, b0 * y0 + b1 * y1 + b2 * y2 + b3 * y3);
  }
}

/** Acrescenta o caminho achatado aos aneis de `svg-table.ts`, pela matriz (a, b, c, d, e, f); `tolerance` e o desvio maximo na SAIDA. */
export function ntuiSvgFlatten(path: NtuiSvgPath, a: number, b: number, c: number, d: number, e: number, f: number, tolerance: number): void {
  const pts = path.pts;
  let p = 0, x0 = 0, y0 = 0, startX = 0, startY = 0;
  for (const op of path.ops) {
    if (op === NTUI_SVG_OP_CLOSE) {
      svgCloseRing();
      x0 = startX;
      y0 = startY;
      continue;
    }
    const last = op === NTUI_SVG_OP_CUBIC ? p + 4 : p, x = pts[last] ?? 0, y = pts[last + 1] ?? 0, ex = a * x + c * y + e, ey = b * x + d * y + f;
    if (op === NTUI_SVG_OP_CUBIC) {
      const x1 = pts[p] ?? 0, y1 = pts[p + 1] ?? 0, x2 = pts[p + 2] ?? 0, y2 = pts[p + 3] ?? 0;
      flattenCubic(x0, y0, a * x1 + c * y1 + e, b * x1 + d * y1 + f, a * x2 + c * y2 + e, b * x2 + d * y2 + f, ex, ey, tolerance);
    } else {
      if (op === NTUI_SVG_OP_MOVE) {
        svgRing(0);
        startX = ex;
        startY = ey;
      }
      svgPoint(ex, ey);
    }
    p = last + 2;
    x0 = ex;
    y0 = ey;
  }
}
