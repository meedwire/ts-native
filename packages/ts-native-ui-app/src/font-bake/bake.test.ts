import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { bakeAppFontFile } from "./bake";
import { FONT_EXTRA_ADVANCE_ASCII_COUNT, fontExtraAdvanceSlot } from "@meedwire/ts-native-ui-engine/text/translit";
import { BUNDLED_SANS_SERIF_700_METRICS, BUNDLED_SANS_SERIF_METRICS } from "@meedwire/ts-native-ui-engine/text/generated/bundled-font-metrics";

const FONTS = resolve(import.meta.dir, "../../fonts");

test("os dados que vão com o motor são os destes arquivos (senão: bun run scripts/generate/gen-font-metrics.ts)", () => {
  for (const [file, bundled] of [["Roboto-Regular.ttf", BUNDLED_SANS_SERIF_METRICS], ["Roboto-Bold.ttf", BUNDLED_SANS_SERIF_700_METRICS]] as const) {
    expect({ ...bakeAppFontFile(resolve(FONTS, file)).metrics, family: bundled.family }).toEqual(bundled);
  }
});

test("o menos matemático U+2212 é o do Roboto: cmap -> glifo 858, hmtx 1170/2048 em", () => {
  expect(BUNDLED_SANS_SERIF_METRICS.advances[FONT_EXTRA_ADVANCE_ASCII_COUNT + fontExtraAdvanceSlot(0x2212)]).toBe(1170);
});
