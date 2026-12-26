import { expect, test } from "bun:test";

Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
  },
});

const { parseColor } = await import("./values/parse-color.ts");

// Vermelho, verde, azul e opacidade que o Chrome da para cada cor. null = ele recusa.
const measured: [string, number[] | null][] = [
  ["oklab(0.6 0.1 -0.1)", [159, 99, 186, 1]], 
  ["oklab(60% 25% -25%)", [159, 99, 186, 1]], 
  ["oklch(0.7 0.15 150)", [76, 184, 106, 1]], 
  ["oklch(70% 0.15 0.5turn)", [0, 188, 162, 1]], 
  ["oklch(0.7 0.4 30)", [255, 0, 0, 1]], 
  ["oklch(0.5 none 30)", [99, 99, 99, 1]], 
  ["lab(50 40 -20)", [171, 90, 154, 1]], 
  ["lab(50% 32% -16%)", [171, 90, 154, 1]], 
  ["lab(5 1 1)", [19, 16, 15, 1]], 
  ["lch(60 50 200)", [0, 166, 173, 1]], 
  ["lch(60% 40% 200deg)", [0, 170, 179, 1]], 
  ["hsl(210 50% 40%)", [51, 102, 153, 1]], 
  ["hsl(0.5turn 50% 40%)", [51, 153, 153, 1]], 
  ["hsl(210, 50%, 40%)", [51, 102, 153, 1]], 
  ["hsl(-30 100 50)", [255, 0, 128, 1]], 
  ["hwb(90 10% 20%)", [115, 204, 26, 1]], 
  ["hwb(90 60% 60%)", [128, 128, 128, 1]], 
  ["color(srgb 0.2 0.4 0.6)", [51, 102, 153, 1]], 
  ["color(display-p3 0.2 0.8 0.4)", [0, 208, 88, 1]], 
  ["color(srgb-linear 0.2 0.4 0.6)", [124, 170, 203, 1]], 
  ["color(a98-rgb 0.3 0.5 0.7)", [29, 128, 182, 1]], 
  ["color(prophoto-rgb 0.3 0.5 0.4)", [0, 155, 117, 1]], 
  ["color(rec2020 0.3 0.5 0.4)", [25, 144, 113, 1]], 
  ["color(xyz 0.3 0.4 0.2)", [139, 182, 107, 1]], 
  ["color(xyz-d50 0.3 0.4 0.2)", [122, 184, 127, 1]], 
  ["rgb(from #336699 b g r)", [153, 102, 51, 1]], 
  ["rgb(from #336699 calc(r + 50) g b / 50%)", [101, 102, 153, 0.5]], 
  ["hsl(from #336699 h s calc(l + 20))", [102, 153, 204, 1]], 
  ["hsl(from #336699 calc(h + 180) s l)", [153, 102, 51, 1]], 
  ["oklch(from #336699 calc(l + 0.2) c h)", [110, 163, 218, 1]], 
  ["oklch(from #336699 l c h / calc(alpha * 0.25))", [51, 102, 153, 0.25]], 
  ["oklab(from red l a b)", [255, 0, 0, 1]], 
  ["lch(from teal 70 c h)", [88, 187, 186, 1]], 
  ["hwb(from teal h 30 b)", [77, 128, 128, 1]], 
  ["color(from red display-p3 r g b)", [255, 0, 0, 1]], 
  ["color-mix(in srgb, red, blue)", [128, 0, 128, 1]], 
  ["color-mix(in srgb, red 25%, blue)", [64, 0, 191, 1]], 
  ["color-mix(in srgb, red, 25% blue)", [191, 0, 64, 1]], 
  ["color-mix(in srgb, red 20%, blue 20%)", [128, 0, 128, 0.4]], 
  ["color-mix(in oklab, red, blue)", [140, 83, 162, 1]], 
  ["color-mix(in oklch, red, blue)", [186, 0, 194, 1]], 
  ["color-mix(in oklch longer hue, red, blue)", [0, 147, 0, 1]], 
  ["color-mix(in oklch, white 40%, blue)", [89, 142, 255, 1]], 
  ["color-mix(in oklch, red, gray 30%)", [221, 79, 64, 1]], 
  ["color-mix(in lab, teal, orange 20%)", [96, 137, 112, 1]], 
  ["color-mix(in lch, teal, orange 20%)", [0, 146, 115, 1]], 
  ["color-mix(in hsl, teal, orange 20%)", [0, 153, 81, 1]], 
  ["color-mix(in hsl increasing hue, orange, teal)", [34, 191, 0, 1]], 
  ["color-mix(in hsl decreasing hue, orange, teal)", [158, 0, 191, 1]], 
  ["color-mix(in hwb, teal, orange)", [34, 191, 0, 1]], 
  ["color-mix(in srgb-linear, teal, orange)", [188, 148, 92, 1]], 
  ["color-mix(in xyz, teal, orange)", [188, 148, 92, 1]], 
  ["color-mix(in display-p3, teal, orange)", [149, 147, 85, 1]], 
  ["color-mix(in srgb, red 30%, transparent)", [255, 0, 0, 0.3]], 
  ["color-mix(in oklab, #336699 40%, transparent)", [51, 102, 153, 0.4]], 
  ["color-mix(in srgb, rgb(255 0 0 / 50%), blue)", [85, 0, 170, 0.75]], 
  ["color-mix(in nope, red, blue)", null], 
  ["color-mix(in srgb longer hue, red, blue)", null], 
  ["color-mix(in srgb, red 0%, blue 0%)", [0, 0, 0, 0]], 
  ["oklch(0.7 0.1)", null], 
  ["color(nope 1 1 1)", null], 
];

for (const [text, want] of measured) test(text, () => {
  const color = parseColor(text);
  if (want === null || color === null) { expect(color).toBe(want); return; }
  const got = [color.r, color.g, color.b, color.a];
  expect(got.every((v, i) => Math.abs(v - want[i]!) <= (i < 3 ? 1 : 0.002)) ? want : got).toEqual(want);
});
