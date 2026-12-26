// The symbols of keys, marks and arrows that a screen uses as text have a drawing of their own in the default face, regular and bold.
import { expect, test } from "bun:test";
import { FONT_ATLAS_SANS_SERIF } from "./generated/font-atlas-sans-serif";
import { FONT_ATLAS_SANS_SERIF_700 } from "./generated/font-atlas-sans-serif-700";
import { fontExtraAdvanceSlot } from "./translit";

const SYMBOLS = "⌘⌥⇧⌃⏎⌫✓✕⋮⋯★☆●○▶◀☰♥∞←↑→↓↔■▲▼";

test("the default faces draw the symbols", () => {
  for (const atlas of [FONT_ATLAS_SANS_SERIF, FONT_ATLAS_SANS_SERIF_700]) {
    const missing = Array.from(SYMBOLS).filter((letter) => {
      const point = letter.codePointAt(0) ?? 0;
      const at = atlas.glyphs.findIndex((value, i) => i % 10 === 0 && value === point);
      return fontExtraAdvanceSlot(point) < 0 || at < 0 || (atlas.glyphs[at + 7] ?? 0) === 0;
    });
    expect(missing).toEqual([]);
  }
});
