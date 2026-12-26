import { ntuiSvgParseMarkup, ntuiSvgRender } from "./svg-document.ts";
import { expect, test } from "bun:test";
import { coverage } from "./svg-coverage.ts";
import type { NtuiSvgPoly } from "./svg-table.ts";

// Referência direta: intersecta cada faixa com cada pixel nas 16 alturas originais.
function reference(polys: NtuiSvgPoly[], evenOdd: boolean, width: number, height: number): Float64Array {
  const data = new Float64Array(width * height);
  for (let j = 0; j < height * 16; j += 1) {
    const y = (j + 0.5) / 16;
    const hits: { x: number; dir: number }[] = [];
    for (const poly of polys) {
      for (let i = 0; i < poly.xs.length; i += 1) {
        const k = (i + 1) % poly.xs.length;
        const dir = (poly.ys[i] ?? 0) < (poly.ys[k] ?? 0) ? 1 : -1;
        const a = dir === 1 ? i : k;
        const b = dir === 1 ? k : i;
        const top = poly.ys[a] ?? 0;
        const bottom = poly.ys[b] ?? 0;
        if (y < top || y >= bottom) continue;
        const x = poly.xs[a] ?? 0;
        const slope = ((poly.xs[b] ?? 0) - x) / (bottom - top);
        hits.push({ x: x + (y - top) * slope, dir });
      }
    }
    hits.sort((a, b) => a.x - b.x);
    let winding = 0;
    let left = 0;
    for (const hit of hits) {
      if (evenOdd ? (winding & 1) === 1 : Math.abs(winding) > 0) {
        for (let x = 0; x < width; x += 1) {
          const overlap = Math.min(x + 1, hit.x) - Math.max(x, left);
          const index = Math.floor(j / 16) * width + x;
          if (overlap > 0) data[index] = (data[index] ?? 0) + overlap / 16;
        }
      }
      left = hit.x;
      winding += hit.dir;
    }
  }
  return data.map(value => Math.min(1, value));
}

test("cobertura e alfa coincidem com a soma direta nas duas regras", () => {
  const outer = { xs: [-2, 20, 14.3, 0.1], ys: [-1, 0, 7.9, 6.2], closed: true };
  const hole = { xs: [2, 2, 13, 13], ys: [1, 6, 6, 1], closed: true };
  const narrow = { xs: [0.2, 0.9, 0.3], ys: [1, 2.5, 5], closed: false };
  const bow = { xs: [0, 17, -1, 18], ys: [0.03125, 8, 8, 0], closed: false };
  for (const polys of [[outer], [outer, hole, narrow, bow], [bow, bow], [narrow], [hole]]) {
    for (const evenOdd of [false, true]) {
      const expected = reference(polys, evenOdd, 17, 9);
      const actual = coverage(polys, evenOdd, 17, 9);
      for (let i = 0; i < expected.length; i += 1) expect(actual[i]).toBeCloseTo(expected[i]!, 2);
    }
  }
});

test("2712x1755 mantém cobertura integral até o último pixel", () => {
  const rect = { xs: [0, 2712, 2712, 0], ys: [0, 0, 1755, 1755], closed: true };
  const data = coverage([rect], false, 2712, 1755);
  expect(data.length).toBe(2712 * 1755);
  expect(data.every(value => value === 1)).toBe(true);
});

test("grade recortada sobre fundo opaco coincide com a cobertura direta", () => {
  const grid = [
    { xs: [1.3, 3.8, 3.8, 1.3], ys: [-1, -1, 30, 30], closed: true },
    { xs: [-1, 21, 21, -1], ys: [7.3, 7.3, 10.6, 10.6], closed: true },
    { xs: [9, 15, 15, 9], ys: [12, 12, 20, 20], closed: true },
    { xs: [0, 19, 16], ys: [22, 23, 28], closed: true },
  ];
  const path = grid.map(poly => "M" + poly.xs.map((x, i) => x + " " + poly.ys[i]).join("L") + "Z").join("");
  for (const rule of ["evenodd", "nonzero"]) {
    const root = ntuiSvgParseMarkup(`<svg viewBox="0 0 19 29"><rect width="19" height="29" fill="#00f"/><path fill="#f00" fill-opacity="0.5" fill-rule="${rule}" d="${path}"/></svg>`);
    if (root === undefined) throw new Error("grade SVG inválida");
    const expected = new Uint8Array(19 * 29 * 4);
    const coverage = reference(grid, rule === "evenodd", 19, 29);
    for (let i = 0; i < coverage.length; i += 1) {
      const alpha = (coverage[i] ?? 0) * 0.5;
      expected.set([Math.round(255 * alpha), 0, Math.round(255 * (1 - alpha)), 255], i * 4);
    }
    // Alfa e cobertura tem 8 bits, como no quadro que a GPU compoe: um passo de diferenca.
    const { pixels } = ntuiSvgRender(root, 19, 29, [0, 0, 0, 1]);
    expect(pixels.length).toBe(expected.length);
    for (let i = 0; i < pixels.length; i += 1) expect(Math.abs(pixels[i]! - expected[i]!)).toBeLessThanOrEqual(1);
  }
});
