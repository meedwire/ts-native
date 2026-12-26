// The symbols of keys, marks and arrows that a screen uses as text have a drawing of their own in the default face, regular and bold.
import { expect, test } from "bun:test";
import { boxWidth, loadOutlines, measureOutline } from "../box-tree/outlines";
import { FONT_FACE_SANS_SERIF, FONT_FACE_SANS_SERIF_700, fontFaceMetrics } from "./faces";
import { FONT_EXTRA_ADVANCE_ASCII_COUNT, fontExtraAdvanceSlot } from "./translit";

const SYMBOLS = "⌘⌥⇧⌃⏎⌫✓✕⋮⋯★☆●○▶◀☰♥∞←↑→↓↔■▲▼";

test("the default faces draw the symbols", () => {
  for (const face of [FONT_FACE_SANS_SERIF, FONT_FACE_SANS_SERIF_700]) {
    const metrics = fontFaceMetrics(face), first = loadOutlines(metrics.outlines);
    const missing = Array.from(SYMBOLS).filter((letter) => {
      const extra = fontExtraAdvanceSlot(letter.codePointAt(0) ?? 0);
      if (extra < 0) return true;
      measureOutline(first + FONT_EXTRA_ADVANCE_ASCII_COUNT + extra, 36 / metrics.baseSize, 0);
      return boxWidth === 0;
    });
    expect(missing).toEqual([]);
  }
});
