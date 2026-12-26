import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { bakeAppFontFile, decodeAtlasRle } from "./bake";
import { FONT_EXTRA_ADVANCE_ASCII_COUNT, fontExtraAdvanceSlot } from "@meedwire/ts-native-ui-engine/text/translit";
import { BUNDLED_SANS_SERIF_METRICS } from "@meedwire/ts-native-ui-engine/text/generated/bundled-font-metrics";
import { FONT_ATLAS_SANS_SERIF } from "@meedwire/ts-native-ui-engine/text/generated/font-atlas-sans-serif";
import { fileOf } from "../packages.ts";

const ROOT = resolve(import.meta.dir, "../../../..");
const ROBOTO = resolve(ROOT, "packages/ts-native-ui-app/fonts/Roboto-Regular.ttf");
const STB_ATLAS = readFileSync(fileOf("@meedwire/ts-native-ui-engine", "src/text/generated/font-atlas-sans-serif.a8.bin"));

type Glyph = { cp: number; u0: number; v0: number; u1: number; v1: number; offX: number; offY: number; w: number; h: number; adv: number };

function glyphsOf(table: number[]): Map<number, Glyph> {
  const out = new Map<number, Glyph>();
  for (let i = 0; i + 9 < table.length; i += 10) {
    out.set(table[i]!, { cp: table[i]!, u0: table[i + 1]!, v0: table[i + 2]!, u1: table[i + 3]!, v1: table[i + 4]!, offX: table[i + 5]!, offY: table[i + 6]!, w: table[i + 7]!, h: table[i + 8]!, adv: table[i + 9]! });
  }
  return out;
}

describe("font-bake contra o atlas do stb_truetype (Roboto Regular, 36 px)", () => {
  const baked = bakeAppFontFile(ROBOTO, { basePx: 36, label: "roboto" });
  const mine = glyphsOf(baked.glyphs);
  const stb = glyphsOf(FONT_ATLAS_SANS_SERIF.glyphs);
  const mineBytes = decodeAtlasRle(new Uint8Array(Buffer.from(baked.atlasRleBase64, "base64")), baked.atlasWidth * baked.atlasHeight);

  test("zoom-out usa o menos matemático U+2212 do Roboto em ambos os atlas", () => {
    // Roboto Regular, cmap U+2212 -> glifo 858, hmtx 1170/2048 em.
    const slot = fontExtraAdvanceSlot(0x2212);
    expect(slot).toBeGreaterThanOrEqual(0);
    for (const [glyphs, metrics] of [[stb, BUNDLED_SANS_SERIF_METRICS], [mine, baked.metrics]] as const) {
      const minus = glyphs.get(0x2212)!;
      expect(minus.w).toBeGreaterThan(minus.h);
      expect(minus.adv).toBe(36 * 1170 / 2048);
      expect(metrics.advances[FONT_EXTRA_ADVANCE_ASCII_COUNT + slot]).toBe(1170);
    }
  });

  test("avanco em px igual ao do stb para ASCII", () => {
    for (let cp = 33; cp <= 126; cp += 1) expect(Math.abs(mine.get(cp)!.adv - stb.get(cp)!.adv)).toBeLessThan(0.01);
  });

  test("caixa de tinta e cobertura batem com o stb (correlacao alta)", () => {
    for (const ch of "AgRé8,%−") {
      const cp = ch.charCodeAt(0);
      const a = mine.get(cp)!;
      const b = stb.get(cp)!;
      // a caixa de tinta pode diferir em ~1-2 px (folga de 1 px a mais na minha); a posicao do desenho nao
      expect(Math.abs(a.offX + a.w / 2 - (b.offX + b.w / 2))).toBeLessThan(1.5);
      expect(Math.abs(a.offY + a.h / 2 - (b.offY + b.h / 2))).toBeLessThan(1.5);
      // soma de cobertura (area da tinta) igual dentro de 3%
      let sumA = 0;
      for (let y = 0; y < a.h; y += 1) for (let x = 0; x < a.w; x += 1) sumA += mineBytes[Math.round(a.v0 * baked.atlasHeight) * baked.atlasWidth + y * baked.atlasWidth + Math.round(a.u0 * baked.atlasWidth) + x]!;
      let sumB = 0;
      for (let y = 0; y < b.h; y += 1) for (let x = 0; x < b.w; x += 1) sumB += STB_ATLAS[Math.round(b.v0 * FONT_ATLAS_SANS_SERIF.atlasHeight) * FONT_ATLAS_SANS_SERIF.atlasWidth + y * FONT_ATLAS_SANS_SERIF.atlasWidth + Math.round(b.u0 * FONT_ATLAS_SANS_SERIF.atlasWidth) + x]!;
      expect(Math.abs(sumA - sumB) / sumB).toBeLessThan(0.03);
    }
  });
});
