import "native:string";
import { mem } from "native:mem";
// SVG: arvore minima de nos, leitor de markup e renderizador para um mapa de pixels. Sem DOM, sem estado global alem do
// retorno por campos de svg-style. O desenho vira marcas (`svg-marks.ts`): retangulos cheios e mascaras so das bordas. O que usa
// `currentColor` recebe a cor de quem pinta, sem novo desenho.
import {
  ntuiSvgFlatten, ntuiSvgParsePath, ntuiSvgPathArc, ntuiSvgPathClose, ntuiSvgPathLine, ntuiSvgPathMove, ntuiSvgPathNew,
  type NtuiSvgPath,
} from "./svg-path.ts";
import {
  NTUI_SVG_CAP_BUTT, NTUI_SVG_CAP_ROUND, NTUI_SVG_CAP_SQUARE, NTUI_SVG_JOIN_BEVEL, NTUI_SVG_JOIN_MITER, NTUI_SVG_JOIN_ROUND,
  SVG_MOST_SIDE, svgFill, svgRingsSoFar, svgStroke,
} from "./svg-raster.ts";
import { SMALL_DRAWING, clearMarks, closeGroup, endShape, forgetLayers, groupsLeft, layMarks, marksLost, openGroup, shapeCount, startShape, writeColors, writeCoverage } from "./svg-marks.ts";
import { svgClear, svgDash, svgRingLength, svgTransform } from "./svg-table.ts";
import {
  ntuiSvgIsSpace, ntuiSvgMatrixMultiply, ntuiSvgMatrixScale, ntuiSvgParseColor, ntuiSvgParseLength, ntuiSvgParseNumberList,
  ntuiSvgParseTransform, ntuiSvgViewBoxMatrix, type NtuiSvgMatrix,
} from "./svg-style.ts";

export interface NtuiSvgNode {
  tag: string;
  names: string[];
  values: string[];
  children: NtuiSvgNode[];
}

/** Raster pronto. `mono`: `pixels` = A8 (w*h bytes, a tinta vem do CSS); senao RGBA com alfa direto (w*h*4 bytes). */
export interface NtuiSvgRaster {
  width: number;
  height: number;
  mono: boolean;
  pixels: Uint8Array;
}

/** `strokeWidth` (JSX) -> `stroke-width`. `viewBox`, `preserveAspectRatio` e `pathLength` ja sao camelCase no SVG e ficam como estao. */
export function ntuiSvgAttrName(name: string): string {
  if (name === "viewBox" || name === "preserveAspectRatio" || name === "pathLength") return name;
  let out = "";
  for (let i = 0; i < name.length; i += 1) {
    const code = name.charCodeAt(i);
    if (code >= 65 && code <= 90) out += "-" + String.fromCharCode(code + 32);
    else out += name.charAt(i);
  }
  return out;
}

export function ntuiSvgNodeNew(tag: string): NtuiSvgNode {
  return { tag, names: [], values: [], children: [] };
}

export function ntuiSvgNodeSet(node: NtuiSvgNode, name: string, value: string): void {
  const key = ntuiSvgAttrName(name);
  const at = node.names.indexOf(key);
  if (at >= 0) {
    node.values[at] = value;
    return;
  }
  node.names.push(key);
  node.values.push(value);
}

export function ntuiSvgAttr(node: NtuiSvgNode, name: string): string {
  const at = node.names.indexOf(name);
  return at >= 0 ? (node.values[at] ?? "") : "";
}

// ---- markup ------------------------------------------------------------------------------------------------------------

function expandStyleAttribute(node: NtuiSvgNode, style: string): void {
  const decls = style.split(";");
  for (let i = 0; i < decls.length; i += 1) {
    const decl = decls[i] ?? "";
    const colon = decl.indexOf(":");
    if (colon <= 0) continue;
    ntuiSvgNodeSet(node, decl.substring(0, colon).trim(), decl.substring(colon + 1).trim());
  }
}

/** Le um documento SVG (arquivo de `<img src="x.svg">`). `undefined` se nao ha elemento raiz `<svg>`. Texto, CDATA e comentarios sao ignorados. */
export function ntuiSvgParseMarkup(text: string): NtuiSvgNode | undefined {
  const n = text.length;
  let i = 0;
  const stack: NtuiSvgNode[] = [];
  let root: NtuiSvgNode | undefined = undefined;
  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt < 0) break;
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    if (text.charCodeAt(lt + 1) === 63 || text.charCodeAt(lt + 1) === 33) {
      const end = text.indexOf(">", lt);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (text.charCodeAt(lt + 1) === 47) {
      const end = text.indexOf(">", lt);
      if (end < 0) break;
      stack.pop();
      i = end + 1;
      continue;
    }
    // tag de abertura: nome, atributos (aspas simples ou duplas), `/>` opcional
    let j = lt + 1;
    while (j < n && !ntuiSvgIsSpace(text.charCodeAt(j)) && text.charCodeAt(j) !== 62 && text.charCodeAt(j) !== 47) j += 1;
    let name = text.substring(lt + 1, j);
    const colon = name.indexOf(":");
    if (colon >= 0) name = name.substring(colon + 1);
    const node = ntuiSvgNodeNew(name);
    let selfClose = false;
    while (j < n) {
      while (j < n && ntuiSvgIsSpace(text.charCodeAt(j))) j += 1;
      const c = text.charCodeAt(j);
      if (c === 62) {
        j += 1;
        break;
      }
      if (c === 47) {
        selfClose = true;
        j += 1;
        continue;
      }
      const attrStart = j;
      while (j < n && text.charCodeAt(j) !== 61 && !ntuiSvgIsSpace(text.charCodeAt(j)) && text.charCodeAt(j) !== 62 && text.charCodeAt(j) !== 47) j += 1;
      const attrName = text.substring(attrStart, j);
      while (j < n && ntuiSvgIsSpace(text.charCodeAt(j))) j += 1;
      let value = "";
      if (text.charCodeAt(j) === 61) {
        j += 1;
        while (j < n && ntuiSvgIsSpace(text.charCodeAt(j))) j += 1;
        const quote = text.charCodeAt(j);
        if (quote === 34 || quote === 39) {
          const close = text.indexOf(quote === 34 ? "\"" : "'", j + 1);
          if (close < 0) return root;
          value = text.substring(j + 1, close);
          j = close + 1;
        }
      }
      if (attrName.length === 0) {
        j += 1;
        continue;
      }
      if (attrName === "style") expandStyleAttribute(node, value);
      else ntuiSvgNodeSet(node, attrName, value);
    }
    if (root === undefined) {
      if (name !== "svg") return undefined;
      root = node;
    } else {
      const parent = stack[stack.length - 1];
      if (parent !== undefined) parent.children.push(node);
    }
    if (!selfClose) stack.push(node);
    i = j;
  }
  return root;
}

// ---- geometria dos elementos ---------------------------------------------------------------------------------------------

function numberAttr(node: NtuiSvgNode, name: string, base: number): number {
  return ntuiSvgParseLength(ntuiSvgAttr(node, name), base, 0);
}

function shapePath(node: NtuiSvgNode, baseW: number, baseH: number): NtuiSvgPath {
  const path = ntuiSvgPathNew();
  const tag = node.tag;
  if (tag === "path") return ntuiSvgParsePath(ntuiSvgAttr(node, "d"));
  if (tag === "rect") {
    const x = numberAttr(node, "x", baseW), y = numberAttr(node, "y", baseH);
    const w = numberAttr(node, "width", baseW), h = numberAttr(node, "height", baseH);
    if (w <= 0 || h <= 0) return path;
    const rxText = ntuiSvgAttr(node, "rx"), ryText = ntuiSvgAttr(node, "ry");
    let rx = rxText.length > 0 ? ntuiSvgParseLength(rxText, baseW, 0) : -1;
    let ry = ryText.length > 0 ? ntuiSvgParseLength(ryText, baseH, 0) : -1;
    if (rx < 0 && ry < 0) {
      rx = 0;
      ry = 0;
    } else if (rx < 0) rx = ry;
    else if (ry < 0) ry = rx;
    rx = Math.min(rx, w / 2);
    ry = Math.min(ry, h / 2);
    if (rx <= 0 || ry <= 0) {
      ntuiSvgPathMove(path, x, y);
      ntuiSvgPathLine(path, x + w, y);
      ntuiSvgPathLine(path, x + w, y + h);
      ntuiSvgPathLine(path, x, y + h);
      ntuiSvgPathClose(path);
      return path;
    }
    ntuiSvgPathMove(path, x + rx, y);
    ntuiSvgPathLine(path, x + w - rx, y);
    ntuiSvgPathArc(path, x + w - rx, y, rx, ry, 0, false, true, x + w, y + ry);
    ntuiSvgPathLine(path, x + w, y + h - ry);
    ntuiSvgPathArc(path, x + w, y + h - ry, rx, ry, 0, false, true, x + w - rx, y + h);
    ntuiSvgPathLine(path, x + rx, y + h);
    ntuiSvgPathArc(path, x + rx, y + h, rx, ry, 0, false, true, x, y + h - ry);
    ntuiSvgPathLine(path, x, y + ry);
    ntuiSvgPathArc(path, x, y + ry, rx, ry, 0, false, true, x + rx, y);
    ntuiSvgPathClose(path);
    return path;
  }
  if (tag === "circle" || tag === "ellipse") {
    const cx = numberAttr(node, "cx", baseW), cy = numberAttr(node, "cy", baseH);
    let rx = 0, ry = 0;
    if (tag === "circle") {
      rx = ntuiSvgParseLength(ntuiSvgAttr(node, "r"), Math.sqrt((baseW * baseW + baseH * baseH) / 2), 0);
      ry = rx;
    } else {
      rx = numberAttr(node, "rx", baseW);
      ry = numberAttr(node, "ry", baseH);
    }
    if (rx <= 0 || ry <= 0) return path;
    ntuiSvgPathMove(path, cx + rx, cy);
    ntuiSvgPathArc(path, cx + rx, cy, rx, ry, 0, false, true, cx, cy + ry);
    ntuiSvgPathArc(path, cx, cy + ry, rx, ry, 0, false, true, cx - rx, cy);
    ntuiSvgPathArc(path, cx - rx, cy, rx, ry, 0, false, true, cx, cy - ry);
    ntuiSvgPathArc(path, cx, cy - ry, rx, ry, 0, false, true, cx + rx, cy);
    ntuiSvgPathClose(path);
    return path;
  }
  if (tag === "line") {
    ntuiSvgPathMove(path, numberAttr(node, "x1", baseW), numberAttr(node, "y1", baseH));
    ntuiSvgPathLine(path, numberAttr(node, "x2", baseW), numberAttr(node, "y2", baseH));
    return path;
  }
  if (tag === "polyline" || tag === "polygon") {
    const pts = ntuiSvgParseNumberList(ntuiSvgAttr(node, "points"));
    const count = Math.floor(pts.length / 2);
    for (let i = 0; i < count; i += 1) {
      const x = pts[i * 2] ?? 0, y = pts[i * 2 + 1] ?? 0;
      if (i === 0) ntuiSvgPathMove(path, x, y);
      else ntuiSvgPathLine(path, x, y);
    }
    if (tag === "polygon" && count > 0) ntuiSvgPathClose(path);
    return path;
  }
  return path;
}

// ---- estilo herdado ------------------------------------------------------------------------------------------------------

interface NtuiSvgStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  cap: number;
  join: number;
  miter: number;
  /** on, off, on, off... in units of the drawing; empty: one line */
  dash: readonly number[];
  dashOffset: number;
  evenOdd: boolean;
  fillOpacity: number;
  strokeOpacity: number;
  color: string;
}

function styleInherit(parent: NtuiSvgStyle, node: NtuiSvgNode): NtuiSvgStyle {
  const s: NtuiSvgStyle = {
    fill: parent.fill, stroke: parent.stroke, strokeWidth: parent.strokeWidth, cap: parent.cap, join: parent.join,
    miter: parent.miter, evenOdd: parent.evenOdd, fillOpacity: parent.fillOpacity, strokeOpacity: parent.strokeOpacity,
    color: parent.color, dash: parent.dash, dashOffset: parent.dashOffset,
  };
  for (let i = 0; i < node.names.length; i += 1) {
    const name = node.names[i] ?? "";
    const value = (node.values[i] ?? "").trim();
    if (value.length === 0 || value === "inherit") continue;
    if (name === "fill") s.fill = value;
    else if (name === "stroke") s.stroke = value;
    else if (name === "stroke-width") s.strokeWidth = ntuiSvgParseLength(value, 100, 1);
    else if (name === "stroke-linecap") s.cap = value === "round" ? NTUI_SVG_CAP_ROUND : value === "square" ? NTUI_SVG_CAP_SQUARE : NTUI_SVG_CAP_BUTT;
    else if (name === "stroke-linejoin") s.join = value === "round" ? NTUI_SVG_JOIN_ROUND : value === "bevel" ? NTUI_SVG_JOIN_BEVEL : NTUI_SVG_JOIN_MITER;
    else if (name === "stroke-miterlimit") s.miter = Math.max(1, ntuiSvgParseLength(value, 1, 4));
    else if (name === "stroke-dasharray") s.dash = dashPattern(value);
    else if (name === "stroke-dashoffset") s.dashOffset = ntuiSvgParseLength(value, 100, 0);
    else if (name === "fill-rule") s.evenOdd = value === "evenodd";
    else if (name === "fill-opacity") s.fillOpacity = Math.min(1, Math.max(0, ntuiSvgParseLength(value, 1, 1)));
    else if (name === "stroke-opacity") s.strokeOpacity = Math.min(1, Math.max(0, ntuiSvgParseLength(value, 1, 1)));
    else if (name === "color") s.color = value;
  }
  return s;
}

// An odd list goes twice; one with a negative number, or with nothing but zeros, is no list.
function dashPattern(text: string): number[] {
  const own = ntuiSvgParseNumberList(text);
  let sum = 0;
  for (const part of own) { if (part < 0) return []; sum += part; }
  if (!(sum > 0)) return [];
  return own.length % 2 === 0 ? own : [...own, ...own];
}

// ---- renderizacao --------------------------------------------------------------------------------------------------------

interface NtuiSvgContext {
  width: number;
  height: number;
  baseW: number;
  baseH: number;
  /** um desenho pequeno: cada forma e uma mascara so */
  small: boolean;
  /** passada seca: so descobre se ha cor FIXA, sem desenhar */
  dry: boolean;
  usedFixed: boolean;
}

// Vermelho, verde, azul e alfa (0..1), e 1 se a cor e a do texto em volta: quem pinta a sabe. Vazio: nada a pintar.
function resolvePaint(ctx: NtuiSvgContext, paint: string, style: NtuiSvgStyle, opacity: number): number[] {
  const text = paint.trim();
  if (text.length === 0 || text === "none") return [];
  const inked = isCurrentColor(text);
  if (!inked) ctx.usedFixed = true;
  const rgba = inked && isCurrentColor(style.color) ? [] : ntuiSvgParseColor(inked ? style.color : text);
  if (rgba.length === 0) return inked ? [0, 0, 0, opacity, 1] : [];
  return [rgba[0] ?? 0, rgba[1] ?? 0, rgba[2] ?? 0, (rgba[3] ?? 1) * opacity, 0];
}
function isCurrentColor(text: string): boolean { return text === "currentColor" || text === "currentcolor"; }

const NTUI_SVG_FLATNESS = 0.05;

function paintRings(ctx: NtuiSvgContext, from: number, to: number, evenOdd: boolean, color: number[]): void {
  startShape(ctx.width, color[0] ?? 0, color[1] ?? 0, color[2] ?? 0, color[3] ?? 1, color[4] === 1, ctx.small);
  svgFill(from, to, evenOdd ? 1 : 0, ctx.width, ctx.height, ctx.small);
  endShape();
}

function drawShape(ctx: NtuiSvgContext, node: NtuiSvgNode, matrix: NtuiSvgMatrix, style: NtuiSvgStyle): void {
  const fill = node.tag === "line" ? [] : resolvePaint(ctx, style.fill, style, style.fillOpacity);
  const stroke = style.strokeWidth > 0 ? resolvePaint(ctx, style.stroke, style, style.strokeOpacity) : [];
  if (ctx.dry || (fill.length === 0 && stroke.length === 0)) return;
  const path = shapePath(node, ctx.baseW, ctx.baseH);
  if (path.ops.length === 0) return;
  const a = matrix[0] ?? 1, b = matrix[1] ?? 0, c = matrix[2] ?? 0, d = matrix[3] ?? 1, e = matrix[4] ?? 0, f = matrix[5] ?? 0;
  if (fill.length > 0) {
    svgClear();
    ntuiSvgFlatten(path, a, b, c, d, e, f, NTUI_SVG_FLATNESS);
    paintRings(ctx, 0, svgRingsSoFar(), style.evenOdd, fill);
  }
  const scale = ntuiSvgMatrixScale(matrix);
  if (stroke.length > 0 && scale > 0) {
    const tolerance = NTUI_SVG_FLATNESS / scale;
    svgClear();
    ntuiSvgFlatten(path, 1, 0, 0, 1, 0, 0, tolerance);
    let from = 0, lines = svgRingsSoFar();
    if (style.dash.length > 0) {
      const units = ntuiSvgParseLength(ntuiSvgAttr(node, "pathLength"), 100, 0);
      let length = 0;
      if (units > 0) for (let r = 0; r < lines; r += 1) length += svgRingLength(r);
      const unit = length > 0 ? length / units : 1, pattern = unit === 1 ? style.dash : style.dash.map((part) => part * unit);
      for (let r = 0; r < lines; r += 1) svgDash(r, pattern, style.dashOffset * unit);
      from = lines;
      lines = svgRingsSoFar();
    }
    svgStroke(from, lines, style.strokeWidth, style.cap, style.join, style.miter, tolerance);
    svgTransform(lines, svgRingsSoFar(), a, b, c, d, e, f);
    paintRings(ctx, lines, svgRingsSoFar(), false, stroke);
  }
}

function drawNode(ctx: NtuiSvgContext, node: NtuiSvgNode, parentMatrix: NtuiSvgMatrix, parentStyle: NtuiSvgStyle): void {
  if (ntuiSvgAttr(node, "display").trim() === "none") return;
  const tag = node.tag;
  const isShape = tag === "path" || tag === "rect" || tag === "circle" || tag === "ellipse" || tag === "line" || tag === "polyline" || tag === "polygon";
  const isGroup = tag === "g" || tag === "svg" || tag === "a";
  if (!isShape && !isGroup) return;
  const style = styleInherit(parentStyle, node);
  const transformText = ntuiSvgAttr(node, "transform");
  const matrix = transformText.length > 0 ? ntuiSvgMatrixMultiply(parentMatrix, ntuiSvgParseTransform(transformText)) : parentMatrix;
  const opacityText = ntuiSvgAttr(node, "opacity").trim();
  const opacity = opacityText.length > 0 ? Math.min(1, Math.max(0, ntuiSvgParseLength(opacityText, 1, 1))) : 1;
  // `opacity` < 1 vale para o elemento INTEIRO (fill + stroke + filhos compostos juntos)
  const group = opacity < 1 && !ctx.dry, shapes = shapeCount, groups = groupsLeft, open = group ? openGroup(opacity) : 0;
  if (isShape) {
    if (ntuiSvgAttr(node, "visibility").trim() !== "hidden") drawShape(ctx, node, matrix, style);
  } else {
    for (const child of node.children) drawNode(ctx, child, matrix, style);
  }
  if (group) closeGroup(open, shapes, groups, opacity);
}

function rootViewBox(root: NtuiSvgNode): number[] {
  const vb = ntuiSvgParseNumberList(ntuiSvgAttr(root, "viewBox"));
  if (vb.length === 4 && (vb[2] ?? 0) > 0 && (vb[3] ?? 0) > 0) return vb;
  const w = ntuiSvgParseLength(ntuiSvgAttr(root, "width"), 0, 300);
  const h = ntuiSvgParseLength(ntuiSvgAttr(root, "height"), 0, 150);
  return [0, 0, w > 0 ? w : 300, h > 0 ? h : 150];
}

/** Tamanho intrinseco em px CSS: atributos `width`/`height` do `<svg>`; ausentes: o do viewBox (proporcao preservada com so um dos dois). */
export function ntuiSvgIntrinsicSize(root: NtuiSvgNode): number[] {
  const vb = rootViewBox(root);
  const vw = vb[2] ?? 300, vh = vb[3] ?? 150;
  const wText = ntuiSvgAttr(root, "width"), hText = ntuiSvgAttr(root, "height");
  const w = wText.length > 0 && !wText.endsWith("%") ? ntuiSvgParseLength(wText, 0, 0) : 0;
  const h = hText.length > 0 && !hText.endsWith("%") ? ntuiSvgParseLength(hText, 0, 0) : 0;
  if (w > 0 && h > 0) return [w, h];
  if (w > 0) return [w, (w * vh) / vw];
  if (h > 0) return [(h * vw) / vh, h];
  return [vw, vh];
}

function baseStyle(): NtuiSvgStyle {
  return {
    fill: "black", stroke: "none", strokeWidth: 1, cap: NTUI_SVG_CAP_BUTT, join: NTUI_SVG_JOIN_MITER, miter: 4, evenOdd: false,
    fillOpacity: 1, strokeOpacity: 1, color: "currentColor", dash: [], dashOffset: 0,
  };
}

function contextFor(root: NtuiSvgNode, width: number, height: number, dry: boolean): NtuiSvgContext {
  const vb = rootViewBox(root);
  return { width, height, baseW: vb[2] ?? 300, baseH: vb[3] ?? 150, small: width <= SMALL_DRAWING && height <= SMALL_DRAWING, dry, usedFixed: false };
}

/** `true` quando todo traco visivel usa `currentColor` (ou nenhum). */
export function ntuiSvgIsMonochrome(root: NtuiSvgNode): boolean {
  const ctx = contextFor(root, 1, 1, true);
  drawNode(ctx, root, [1, 0, 0, 1, 0, 0], baseStyle());
  return !ctx.usedFixed;
}

function rootMatrix(root: NtuiSvgNode, width: number, height: number): NtuiSvgMatrix {
  const vb = rootViewBox(root);
  return ntuiSvgViewBoxMatrix(vb[0] ?? 0, vb[1] ?? 0, vb[2] ?? 1, vb[3] ?? 1, width, height, ntuiSvgAttr(root, "preserveAspectRatio"));
}

/**
 * Deixa em `svg-marks.ts` as marcas do documento numa caixa `width x height` (pixels FISICOS, inteiros). `false` se nao cabe nas tabelas.
 */
export function ntuiSvgMark(root: NtuiSvgNode, width: number, height: number): boolean {
  clearMarks();
  if (width > SVG_MOST_SIDE || height > SVG_MOST_SIDE) return false;
  drawNode(contextFor(root, width, height, false), root, rootMatrix(root, width, height), baseStyle());
  return !marksLost;
}

/** O desenho como imagem: 1 byte por pixel (cobertura) se so usa `currentColor`, senao 4 (RGBA, alfa direto). */
export function ntuiSvgRender(root: NtuiSvgNode, pxWidth: number, pxHeight: number, currentColor: number[]): NtuiSvgRaster {
  const width = Math.max(1, Math.round(pxWidth)), height = Math.max(1, Math.round(pxHeight)), mono = ntuiSvgIsMonochrome(root);
  const pixels = new Uint8Array(width * height * (mono ? 1 : 4)), ink = mono ? 255 << 24 : ntuiSvgInk(currentColor);
  const layer = ntuiSvgMark(root, width, height) ? layMarks(width, height, ink) : 0;
  if (layer === 0) return { width, height, mono, pixels };
  if (mono) writeCoverage(layer, width * height, layer);
  else writeColors(layer, width * height, layer);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = mem.readU8(layer, i);
  forgetLayers(width * height * 4);
  return { width, height, mono, pixels };
}
function ntuiSvgInk(color: number[]): number {
  const part = (i: number): number => Math.round((color[i] ?? 0) * 255);
  return part(0) | (part(1) << 8) | (part(2) << 16) | (part(3) << 24);
}
