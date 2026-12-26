import { console } from "native:console";
import { ntuiSvgParseMarkup, ntuiSvgRender, ntuiSvgIntrinsicSize, type NtuiSvgNode, type NtuiSvgRaster } from "../../../packages/ts-native-ui-engine/src/svg/svg-document.ts";

// SVG rasterizado pelo motor (A8 + tinta para icone monocromatico, RGBA para cor fixa): geometria da caixa, pixels de 6 formas,
// currentColor, stroke, 1x e 2x. Mesmo texto no Bun e no nativo (check:ui compara linha a linha).
let pass = 0;
let fail = 0;
function check(name: string, ok: boolean): void {
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log("SVG_RASTER_FAIL " + name);
  }
}
function parse(markup: string): NtuiSvgNode {
  const root = ntuiSvgParseMarkup(markup);
  if (root === undefined) return { tag: "svg", names: [], values: [], children: [] };
  return root;
}
function alpha(r: NtuiSvgRaster, x: number, y: number): number {
  return r.mono ? (r.pixels[y * r.width + x] ?? 0) : (r.pixels[(y * r.width + x) * 4 + 3] ?? 0);
}
const black = [0, 0, 0, 1];

const rect = ntuiSvgRender(parse('<svg viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="4" fill="currentColor"/></svg>'), 16, 16, black);
check("rect mono", rect.mono);
check("rect centro", alpha(rect, 8, 8) === 255);
check("rect canto arredondado", alpha(rect, 2, 2) < 40);
check("rect fora", alpha(rect, 0, 0) === 0);

const circle = ntuiSvgRender(parse('<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg>'), 16, 16, black);
check("circle centro", alpha(circle, 8, 8) === 255);
check("circle canto", alpha(circle, 1, 1) === 0);

const ellipse = ntuiSvgRender(parse('<svg viewBox="0 0 16 16"><ellipse cx="8" cy="8" rx="7" ry="3" fill="currentColor"/></svg>'), 16, 16, black);
check("ellipse largo", alpha(ellipse, 2, 8) === 255);
check("ellipse alto", alpha(ellipse, 8, 2) === 0);

const line = ntuiSvgRender(parse('<svg viewBox="0 0 16 16"><line x1="4" y1="8" x2="12" y2="8" stroke="currentColor" stroke-width="2"/></svg>'), 16, 16, black);
check("line traco", alpha(line, 8, 7) === 255 && alpha(line, 8, 8) === 255);
check("line fora", alpha(line, 8, 5) === 0 && alpha(line, 3, 8) === 0);

const polygon = ntuiSvgRender(parse('<svg viewBox="0 0 16 16"><polygon points="8,2 14,14 2,14" fill="currentColor"/></svg>'), 16, 16, black);
check("polygon dentro", alpha(polygon, 8, 10) === 255);
check("polygon fora", alpha(polygon, 8, 1) === 0 && alpha(polygon, 1, 13) === 0);

const polyline = ntuiSvgRender(parse('<svg viewBox="0 0 16 16"><polyline points="2,12 8,4 14,12" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'), 16, 16, black);
check("polyline vertice", alpha(polyline, 8, 5) > 200);
check("polyline fill none", alpha(polyline, 8, 10) === 0);

const path = ntuiSvgRender(parse('<svg viewBox="0 0 16 16"><g transform="translate(2 2)"><path fill-rule="evenodd" fill="currentColor" d="M0 0H12V12H0Z M3 3H9V9H3Z"/></g></svg>'), 16, 16, black);
check("path evenodd furo", alpha(path, 8, 8) === 0 && alpha(path, 3, 3) === 255);

const mixed = ntuiSvgRender(parse('<svg viewBox="0 0 16 16"><rect width="8" height="16" fill="#ff0000"/><rect x="8" width="8" height="16" fill="currentColor"/></svg>'), 16, 16, [0, 0, 1, 1]);
check("rgba fixa", !mixed.mono && mixed.pixels[(8 * 16 + 2) * 4] === 255 && mixed.pixels[(8 * 16 + 2) * 4 + 2] === 0);
check("rgba currentColor", mixed.pixels[(8 * 16 + 12) * 4] === 0 && mixed.pixels[(8 * 16 + 12) * 4 + 2] === 255);

const icon = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M3 8H13M9 4L13 8L9 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const size = ntuiSvgIntrinsicSize(parse(icon));
check("caixa intrinseca", size[0] === 16 && size[1] === 16);
const x1 = ntuiSvgRender(parse(icon), 16, 16, black);
const x2 = ntuiSvgRender(parse(icon), 32, 32, black);
let s1 = 0;
let s2 = 0;
for (let i = 0; i < x1.pixels.length; i += 1) s1 += x1.pixels[i] ?? 0;
for (let i = 0; i < x2.pixels.length; i += 1) s2 += x2.pixels[i] ?? 0;
check("2x tem 4x a tinta", s2 / s1 > 3.9 && s2 / s1 < 4.1);
check("2x haste nitida", alpha(x2, 20, 16) === 255);

console.log("SVG_RASTER pass=" + pass + " fail=" + fail);
console.log("TS_NATIVE_UI_SVG_RASTER_DONE");
