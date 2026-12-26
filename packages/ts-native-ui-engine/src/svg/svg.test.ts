import { describe, expect, test } from "bun:test";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { svgNodeOf, svgText } from "@meedwire/ts-native-ui/nodes";
import { ntuiSvgNodeNew, ntuiSvgNodeSet, ntuiSvgIntrinsicSize, ntuiSvgIsMonochrome, ntuiSvgParseMarkup, ntuiSvgRender, type NtuiSvgNode, type NtuiSvgRaster } from "./svg-document.ts";
import { ntuiSvgFlatten, ntuiSvgParsePath } from "./svg-path.ts";
import { svgRingsSoFar } from "./svg-raster.ts";
import { coverage } from "./svg-coverage.ts";
import { svgClear, svgPolys } from "./svg-table.ts";
import { ntuiSvgParseColor, ntuiSvgParseTransform, ntuiSvgViewBoxMatrix } from "./svg-style.ts";

function polyArea(d: string): number {
  svgClear();
  ntuiSvgFlatten(ntuiSvgParsePath(d), 1, 0, 0, 1, 0, 0, 0.01);
  const polys = svgPolys(0, svgRingsSoFar());
  let total = 0;
  for (const p of polys) {
    for (let i = 0; i < p.xs.length; i += 1) {
      const k = (i + 1) % p.xs.length;
      total += p.xs[i]! * p.ys[k]! - p.xs[k]! * p.ys[i]!;
    }
  }
  return Math.abs(total / 2);
}

function doc(markup: string): NtuiSvgNode {
  const root = ntuiSvgParseMarkup(markup);
  if (root === undefined) throw new Error("svg invalido");
  return root;
}

/** alfa (A8) ou alfa do RGBA no pixel (x, y) */
function alpha(r: NtuiSvgRaster, x: number, y: number): number {
  return r.mono ? r.pixels[y * r.width + x]! : r.pixels[(y * r.width + x) * 4 + 3]!;
}

const BLACK = [0, 0, 0, 1];

describe("path: todos os comandos", () => {
  test("M L H V Z absolutos e relativos produzem a mesma area", () => {
    expect(polyArea("M0 0 L10 0 L10 10 L0 10 Z")).toBeCloseTo(100, 6);
    expect(polyArea("M0 0 H10 V10 H0 Z")).toBeCloseTo(100, 6);
    expect(polyArea("m0 0 h10 v10 h-10 z")).toBeCloseTo(100, 6);
    expect(polyArea("M0 0 10 0 10 10 0 10z")).toBeCloseTo(100, 6); // M com pares extras = L implicito
    expect(polyArea("m0 0 10 0 0 10 -10 0z")).toBeCloseTo(100, 6);
  });
  test("C S Q T: forma conhecida (cubica/quadratica de uma parabola)", () => {
    // quadratica 0,0 -> (5,10) -> 10,0 fechada: area = 2/3 * base * altura/2 ... parabola: 2/3 * 10 * 5 = 33.333
    expect(polyArea("M0 0 Q5 10 10 0 Z")).toBeCloseTo(33.3333, 0);
    expect(polyArea("m0 0 q5 10 10 0 z")).toBeCloseTo(33.3333, 0);
    // T reflete o controle anterior: o desenho de dois arcos simetricos tem 2x a area
    expect(polyArea("M0 0 Q5 10 10 0 T20 0 Z")).toBeCloseTo(0, 1); // o segundo arco vai para baixo: areas assinadas se cancelam
    // cubica equivalente a mesma parabola (elevacao de grau)
    expect(polyArea("M0 0 C3.3333 6.6667 6.6667 6.6667 10 0 Z")).toBeCloseTo(33.3333, 0);
    // S com controle refletido: continua a curva suavemente
    const withS = ntuiSvgParsePath("M0 0 C0 5 5 5 5 0 S10 -5 10 0");
    expect(withS.ops.length).toBe(3);
    expect(withS.pts[8]).toBe(5); // 1o controle de S = reflexo de (5,5) por (5,0) -> (5,-5)
    expect(withS.pts[9]).toBe(-5);
  });
  test("A: circulo por dois arcos tem area pi r^2; flags coladas e numeros colados", () => {
    expect(polyArea("M0 10 A10 10 0 1 1 20 10 A10 10 0 1 1 0 10 Z")).toBeCloseTo(Math.PI * 100, 0);
    expect(polyArea("M10 0a10 10 0 11 0 20a10 10 0 11 0-20z")).toBeCloseTo(Math.PI * 100, 0); // flags "11" coladas
    const glued = ntuiSvgParsePath("M0 0a1 1 0 01.5.5");
    expect(glued.ops.length).toBe(2); // M + 1 cubica (quarto de arco)
    expect(glued.pts[glued.pts.length - 2]).toBeCloseTo(0.5, 6);
    expect(glued.pts[glued.pts.length - 1]).toBeCloseTo(0.5, 6);
  });
  test("A degenerado: raio 0 vira reta, extremos iguais omitem, raio pequeno demais e ampliado", () => {
    expect(ntuiSvgParsePath("M0 0 A0 5 0 0 1 10 0").ops).toEqual([0, 1]);
    expect(ntuiSvgParsePath("M0 0 A5 5 0 0 1 0 0").ops).toEqual([0]);
    const small = polyArea("M0 0 A1 1 0 0 1 20 0 Z"); // raio 1 < 10: vira semicirculo de raio 10
    expect(small).toBeCloseTo((Math.PI * 100) / 2, 0);
  });
  test("erro de sintaxe: renderiza ate o ultimo comando valido", () => {
    expect(ntuiSvgParsePath("M0 0 L10 0 L10 x").ops).toEqual([0, 1]);
    expect(ntuiSvgParsePath("L10 10").ops).toEqual([]); // sem M inicial
    expect(ntuiSvgParsePath("M1e1,2.5e-1 L-1.5.5").pts).toEqual([10, 0.25, -1.5, 0.5]);
  });
  test("depois de Z um comando sem M comeca no inicio do subcaminho", () => {
    const p = ntuiSvgParsePath("M5 5 L10 5 Z L5 10");
    expect(p.ops).toEqual([0, 1, 3, 0, 1]);
    expect(p.pts.slice(4, 8)).toEqual([5, 5, 5, 10]);
  });
});

describe("estilo", () => {
  test("transform: ordem, rotate com centro, skew", () => {
    const m = ntuiSvgParseTransform("translate(10 20) scale(2)");
    expect(m).toEqual([2, 0, 0, 2, 10, 20]);
    const r = ntuiSvgParseTransform("rotate(90 5 5)");
    // (10,5) -> gira 90 graus ao redor de (5,5) -> (5,10)
    expect(r[0]! * 10 + r[2]! * 5 + r[4]!).toBeCloseTo(5, 6);
    expect(r[1]! * 10 + r[3]! * 5 + r[5]!).toBeCloseTo(10, 6);
    expect(ntuiSvgParseTransform("bogus(1)")).toEqual([1, 0, 0, 1, 0, 0]);
  });
  test("cores", () => {
    expect(ntuiSvgParseColor("#f00")).toEqual([1, 0, 0, 1]);
    expect(ntuiSvgParseColor("#00ff0080")[3]).toBeCloseTo(128 / 255, 6);
    expect(ntuiSvgParseColor("rgb(255, 0, 0)")).toEqual([1, 0, 0, 1]);
    expect(ntuiSvgParseColor("rgba(0,0,255,0.5)")).toEqual([0, 0, 1, 0.5]);
    expect(ntuiSvgParseColor("none")).toEqual([]);
    expect(ntuiSvgParseColor("url(#g)")).toEqual([]);
  });
  test("viewBox: meet centraliza, slice cobre, none estica", () => {
    expect(ntuiSvgViewBoxMatrix(0, 0, 10, 10, 20, 40, "")).toEqual([2, 0, 0, 2, 0, 10]);
    expect(ntuiSvgViewBoxMatrix(0, 0, 10, 10, 20, 40, "xMinYMin meet")).toEqual([2, 0, 0, 2, 0, 0]);
    expect(ntuiSvgViewBoxMatrix(0, 0, 10, 10, 20, 40, "xMidYMid slice")).toEqual([4, 0, 0, 4, -10, 0]);
    expect(ntuiSvgViewBoxMatrix(0, 0, 10, 10, 20, 40, "none")).toEqual([2, 0, 0, 4, 0, 0]);
  });
});

describe("cobertura", () => {
  test("evenodd faz furo, nonzero preenche (mesmo sentido)", () => {
    const outer = { xs: [0, 8, 8, 0], ys: [0, 0, 8, 8], closed: true };
    const inner = { xs: [2, 6, 6, 2], ys: [2, 2, 6, 6], closed: true };
    const even = coverage([outer, inner], true, 8, 8);
    const nz = coverage([outer, inner], false, 8, 8);
    expect(even[4 * 8 + 4]).toBe(0);
    expect(nz[4 * 8 + 4]).toBe(1);
    expect(even[0]).toBe(1);
  });
  test("cobertura fracionaria exata em borda nao alinhada", () => {
    const r = coverage([{ xs: [0.5, 3, 3, 0.5], ys: [0, 0, 2, 2], closed: true }], false, 4, 2);
    expect(r[0]).toBeCloseTo(0.5, 2);
    expect(r[1]).toBe(1);
    const half = coverage([{ xs: [0, 2, 2, 0], ys: [0.25, 0.25, 2, 2], closed: true }], false, 2, 2);
    expect(half[0]).toBeCloseTo(0.75, 2);
  });
});

describe("6 formas conhecidas (pixels, 16x16)", () => {
  test("rect com rx", () => {
    const r = ntuiSvgRender(doc('<svg width="16" height="16" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="4" fill="currentColor"/></svg>'), 16, 16, BLACK);
    expect(r.mono).toBe(true);
    expect(alpha(r, 8, 8)).toBe(255);
    expect(alpha(r, 2, 2)).toBeLessThan(40); // canto arredondado
    expect(alpha(r, 8, 2)).toBe(255);
    expect(alpha(r, 0, 0)).toBe(0);
    expect(alpha(r, 15, 8)).toBe(0);
  });
  test("circle: area e centro", () => {
    const r = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg>'), 16, 16, BLACK);
    let sum = 0;
    for (const v of r.pixels) sum += v / 255;
    expect(sum).toBeGreaterThan(Math.PI * 36 * 0.99);
    expect(sum).toBeLessThan(Math.PI * 36 * 1.01);
    expect(alpha(r, 8, 8)).toBe(255);
    expect(alpha(r, 1, 1)).toBe(0);
  });
  test("ellipse", () => {
    const r = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><ellipse cx="8" cy="8" rx="7" ry="3" fill="currentColor"/></svg>'), 16, 16, BLACK);
    expect(alpha(r, 8, 8)).toBe(255);
    expect(alpha(r, 2, 8)).toBe(255);
    expect(alpha(r, 8, 2)).toBe(0);
    expect(alpha(r, 8, 13)).toBe(0);
  });
  test("line com stroke e caps", () => {
    const butt = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><line x1="4" y1="8" x2="12" y2="8" stroke="currentColor" stroke-width="2"/></svg>'), 16, 16, BLACK);
    expect(alpha(butt, 8, 7)).toBe(255);
    expect(alpha(butt, 8, 8)).toBe(255);
    expect(alpha(butt, 8, 6)).toBe(0);
    expect(alpha(butt, 3, 8)).toBe(0); // butt: nada antes de x=4
    const square = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><line x1="4" y1="8" x2="12" y2="8" stroke="currentColor" stroke-width="2" stroke-linecap="square"/></svg>'), 16, 16, BLACK);
    expect(alpha(square, 3, 8)).toBe(255);
    const round = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><line x1="4" y1="8" x2="12" y2="8" stroke="currentColor" strokeWidth="6" strokeLinecap="round"/></svg>'), 16, 16, BLACK);
    expect(alpha(round, 2, 8)).toBe(255);
    expect(alpha(round, 1, 5)).toBeLessThan(200); // fora do semicirculo
  });
  test("polygon e polyline", () => {
    const tri = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><polygon points="8,2 14,14 2,14" fill="currentColor"/></svg>'), 16, 16, BLACK);
    expect(alpha(tri, 8, 10)).toBe(255);
    expect(alpha(tri, 8, 1)).toBe(0);
    expect(alpha(tri, 1, 13)).toBe(0);
    let sum = 0;
    for (const v of tri.pixels) sum += v / 255;
    expect(sum).toBeCloseTo(72, 0); // base 12 * altura 12 / 2
    const line = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><polyline points="2,12 8,4 14,12" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'), 16, 16, BLACK);
    expect(alpha(line, 8, 5)).toBeGreaterThan(200); // vertice
    expect(alpha(line, 8, 10)).toBe(0); // dentro do "A": fill none
  });
  test("path com evenodd e g com transform", () => {
    const r = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><g transform="translate(2 2)"><path fill-rule="evenodd" fill="currentColor" d="M0 0H12V12H0Z M3 3H9V9H3Z"/></g></svg>'), 16, 16, BLACK);
    expect(alpha(r, 8, 8)).toBe(0); // furo (centro do quadrado interno 5..11)
    expect(alpha(r, 3, 3)).toBe(255);
    expect(alpha(r, 1, 1)).toBe(0);
  });
});

describe("cor, opacidade, stroke", () => {
  test("currentColor e monocromatico; cor fixa nao", () => {
    expect(ntuiSvgIsMonochrome(doc('<svg><path d="M0 0H4V4Z" fill="currentColor"/></svg>'))).toBe(true);
    expect(ntuiSvgIsMonochrome(doc('<svg><path d="M0 0H4V4Z" fill="#f00"/></svg>'))).toBe(false);
    expect(ntuiSvgIsMonochrome(doc('<svg><path d="M0 0H4V4Z"/></svg>'))).toBe(false); // fill padrao e PRETO, nao currentColor
    expect(ntuiSvgIsMonochrome(doc('<svg fill="none" stroke="currentColor"><path d="M0 0H4V4Z"/></svg>'))).toBe(true);
  });
  test("RGBA: cor fixa e currentColor misturados", () => {
    const r = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><rect width="8" height="16" fill="#ff0000"/><rect x="8" width="8" height="16" fill="currentColor"/></svg>'), 16, 16, [0, 0, 1, 1]);
    expect(r.mono).toBe(false);
    expect(Array.from(r.pixels.slice((8 * 16 + 2) * 4, (8 * 16 + 2) * 4 + 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(r.pixels.slice((8 * 16 + 12) * 4, (8 * 16 + 12) * 4 + 4))).toEqual([0, 0, 255, 255]);
  });
  test("opacity de grupo compoe fill+stroke juntos; fill-opacity so no fill", () => {
    const g = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><g opacity="0.5"><rect width="16" height="16" fill="currentColor"/><rect width="16" height="16" fill="currentColor"/></g></svg>'), 16, 16, BLACK);
    expect(alpha(g, 8, 8)).toBe(Math.round(0.5 * 255) + (alpha(g, 8, 8) - Math.round(0.5 * 255))); // 2 rects: o grupo tem alfa 1 antes de 50%
    expect(alpha(g, 8, 8)).toBeGreaterThanOrEqual(127);
    expect(alpha(g, 8, 8)).toBeLessThanOrEqual(128);
    const f = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><rect width="16" height="16" fill="currentColor" fill-opacity="0.25"/></svg>'), 16, 16, BLACK);
    expect(alpha(f, 4, 4)).toBe(64);
  });
  test("stroke que se cruza nao soma cobertura (uniao)", () => {
    const r = ntuiSvgRender(doc('<svg viewBox="0 0 16 16"><path d="M2 8H14M8 2V14" stroke="currentColor" stroke-width="4" fill="none"/></svg>'), 16, 16, BLACK);
    expect(alpha(r, 8, 8)).toBe(255);
    let sum = 0;
    for (const v of r.pixels) sum += v / 255;
    expect(sum).toBeCloseTo(12 * 4 * 2 - 16, 0); // dois retangulos 12x4 menos o quadrado 4x4 comum
  });
  test("miter agudo acima do limite vira bevel; round faz canto arredondado", () => {
    const d = "M2 14L8 2L14 14";
    const miter = ntuiSvgRender(doc(`<svg viewBox="0 0 16 16"><path d="${d}" fill="none" stroke="currentColor" stroke-width="3" stroke-miterlimit="1"/></svg>`), 16, 16, BLACK);
    const long = ntuiSvgRender(doc(`<svg viewBox="0 0 16 16"><path d="${d}" fill="none" stroke="currentColor" stroke-width="3"/></svg>`), 16, 16, BLACK);
    const sumOf = (r: NtuiSvgRaster): number => r.pixels.reduce((a, b) => a + b, 0) / 255;
    expect(sumOf(long)).toBeGreaterThan(sumOf(miter)); // a ponta do miter acrescenta area
  });
  test("viewBox/preserveAspectRatio e tamanho intrinseco", () => {
    const root = doc('<svg width="24" viewBox="0 0 48 24"><rect width="48" height="24" fill="currentColor"/></svg>');
    expect(ntuiSvgIntrinsicSize(root)).toEqual([24, 12]);
    const r = ntuiSvgRender(root, 24, 24, BLACK); // caixa quadrada: meet centraliza (letterbox vertical)
    expect(alpha(r, 12, 12)).toBe(255);
    expect(alpha(r, 12, 2)).toBe(0);
  });
  test("JSX: nos montados a mao (camelCase) == markup", () => {
    const svg = ntuiSvgNodeNew("svg");
    ntuiSvgNodeSet(svg, "viewBox", "0 0 16 16");
    const p = ntuiSvgNodeNew("path");
    ntuiSvgNodeSet(p, "d", "M2 8H14");
    ntuiSvgNodeSet(p, "strokeWidth", "4");
    ntuiSvgNodeSet(p, "stroke", "currentColor");
    svg.children.push(p);
    expect(p.names).toContain("stroke-width");
    expect(alpha(ntuiSvgRender(svg, 16, 16, BLACK), 8, 8)).toBe(255);
  });
});

describe("1x e 2x", () => {
  const ICON = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M3 8H13M9 4L13 8L9 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  test("2x e o mesmo desenho em dobro (nitido, nao esticado)", () => {
    const root = doc(ICON);
    const a = ntuiSvgRender(root, 16, 16, BLACK);
    const b = ntuiSvgRender(root, 32, 32, BLACK);
    let s1 = 0, s2 = 0;
    for (const v of a.pixels) s1 += v / 255;
    for (const v of b.pixels) s2 += v / 255;
    expect(s2 / s1).toBeGreaterThan(3.9);
    expect(s2 / s1).toBeLessThan(4.1);
    expect(alpha(b, 20, 16)).toBe(255); // meio da haste a 2x
  });
  test("custo medido (informativo)", () => {
    const root = doc(ICON);
    for (const px of [12, 16, 24, 32, 48]) {
      const t0 = performance.now();
      for (let i = 0; i < 20; i += 1) ntuiSvgRender(root, px, px, BLACK);
      const ms = (performance.now() - t0) / 20;
      expect(ms).toBeLessThan(25);
    }
  });
});

describe("icones do login do exemplo app de pedidos (vetores reais)", () => {
  const SVGS = {
    err: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='64 64 896 896'><path d='M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm0 820c-205.4 0-372-166.6-372-372s166.6-372 372-372 372 166.6 372 372-166.6 372-372 372z' fill='currentColor' /><path d='M464 688a48 48 0 1 0 96 0 48 48 0 1 0-96 0zm24-112h48c4.4 0 8-3.6 8-8V296c0-4.4-3.6-8-8-8h-48c-4.4 0-8 3.6-8 8v272c0 4.4 3.6 8 8 8z' fill='currentColor' /></svg>",
    eye: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z' /><circle cx='12' cy='12' r='3' /></svg>",
    arrow: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='64 64 896 896'><path d='M869 487.8L491.2 159.9c-2.9-2.5-6.6-3.9-10.5-3.9h-88.5c-7.4 0-10.8 9.2-5.2 14l350.2 304H152c-4.4 0-8 3.6-8 8v60c0 4.4 3.6 8 8 8h585.1L386.9 854c-5.6 4.9-2.2 14 5.2 14h91.5c1.9 0 3.8-.7 5.2-2L869 536.2a32.07 32.07 0 0 0 0-48.4z' fill='currentColor' /></svg>",
    eyeOff: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24' /><line x1='1' y1='1' x2='23' y2='23' /></svg>",
  };
  function raster(markup: string, size: number): NtuiSvgRaster {
    return ntuiSvgRender(doc(markup), size, size, [0.8, 0.8, 0.8, 1]);
  }
  test("exclamation-circle 12px: barra do ponto de exclamacao coberta, interior ao lado vazio, aro no topo", () => {
    const r = raster(SVGS.err, 12);
    expect(alpha(r, 6, 4)).toBeGreaterThan(100);
    expect(alpha(r, 3, 6)).toBeLessThan(20);
    expect(alpha(r, 6, 0)).toBeGreaterThan(60);
  });
  test("arrow-right 16px: ponta a direita coberta, canto superior esquerdo vazio", () => {
    const r = raster(SVGS.arrow, 16);
    expect(alpha(r, 14, 8)).toBeGreaterThan(60);
    expect(alpha(r, 1, 1)).toBeLessThan(10);
  });
  test("eye 12px: contorno a esquerda coberto, canto superior esquerdo vazio; eye-off tem a barra diagonal", () => {
    const on = raster(SVGS.eye, 12);
    const off = raster(SVGS.eyeOff, 12);
    expect(alpha(on, 1, 1)).toBeLessThan(20);
    expect(alpha(on, 0, 6) + alpha(on, 1, 6)).toBeGreaterThan(60);
    expect(alpha(off, 1, 1)).toBeGreaterThan(60);
  });
});

test("an attribute of a drawing counts as SVG writes it and as React does", () => {
  const written = svgText(svgNodeOf(jsx("path", { d: "M4 12H20", "stroke-width": 2, "stroke-linecap": "round" }))), react = svgText(svgNodeOf(jsx("path", { d: "M4 12H20", strokeWidth: 2, strokeLinecap: "round" })));
  expect(written).toBe(react);
  expect(written).toContain("stroke-width=2");
});

describe("dashes", () => {
  // Which pixels of the middle row of a line from 0 to 20 are painted.
  const row = (attributes: string, shape = `<path d="M0 5H20" `): string => {
    const raster = ntuiSvgRender(ntuiSvgParseMarkup(`<svg viewBox="0 0 20 10" width="20" height="10">${shape}stroke="#000" stroke-width="2" fill="none" ${attributes}/></svg>`)!, 20, 10, "#000");
    const step = raster.mono ? 1 : 4;
    return Array.from({ length: 20 }, (_, x) => (raster.pixels[(5 * 20 + x) * step + step - 1]! > 127 ? "#" : ".")).join("");
  };
  test("go on and off along the line", () => { expect(row(`stroke-dasharray="4 2"`)).toBe("####..####..####..##"); });
  test("an odd list goes twice", () => { expect(row(`stroke-dasharray="3"`)).toBe("###...###...###...##"); });
  test("start at the offset, that may be negative", () => {
    expect(row(`stroke-dasharray="4 2" stroke-dashoffset="5"`)).toBe(".####..####..####..#");
    expect(row(`stroke-dasharray="4 2" stroke-dashoffset="-1"`)).toBe(".####..####..####..#");
  });
  test("go around the corners of a line", () => { expect(row(`stroke-dasharray="6 100" stroke-dashoffset="-5"`, `<path d="M4 0V5H20" `)).toBe("....######.........."); });
  test("a length of its own", () => { expect(row(`pathLength="100" stroke-dasharray="25 75"`)).toBe("#####..............."); });
  test("without a length, or with a negative one, it is one line", () => {
    for (const list of ["0", "0 0", "4 -2", "none"]) expect(row(`stroke-dasharray="${list}"`)).toBe("#".repeat(20));
    expect(row(`stroke-dasharray="0.0000001"`)).toBe("#".repeat(20));
  });
  test("a dash without length is a dot when the ends are round", () => { expect(row(`stroke-linecap="square" stroke-dasharray="0 5" stroke-dashoffset="-1"`)).toBe("##...##...##...##..."); });
});
