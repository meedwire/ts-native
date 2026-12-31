import { afterAll, beforeAll, expect, test } from "bun:test";
import { clearTree } from "./compose";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { COPY, SHEET_WIDTH, colorHeight, copyCount, copyTable, renewSheet, sheetHeight } from "./ink";
import { registerAppFontFace } from "../text/app-fonts";
import { fontFaceMetrics } from "../text/faces";
import { reserveRegion } from "./memory";
import { Q_BITS, Q_EMOJI, Q_GLYPH, QUAD } from "./paint";
import { fillSheet, rasterize } from "./raster";
import { Screen } from "./screen";
import { Y_STEP } from "./soften";
import { CANVAS_WIDTH, PEN_X, PEN_Y, SYSTEM_SIZE, setSystemLetters, systemMasks } from "./system-letters";
import { FACE_BYTES, PIECE, P_END, TEXT, T_FIRST, T_LETTERS, T_PIECES, T_WIDTH, faceTable, measureText, newText, pieceTable, readyFace, textTable } from "./text";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

const W = 400, H = 300, quads = reserveRegion(400 * QUAD), utf8 = new TextDecoder();

// A system whose every letter is a full square of half the font size over the baseline, one font size wide.
const measured: string[] = [], drawn: string[] = [];
function lettersAt(bytes: number, count: number): string { return utf8.decode(Uint8Array.from({ length: count }, (_, i) => mem.readU8(bytes, i))); }
const fake = {
  measure(bytes: number, count: number): number {
    const letter = lettersAt(bytes, count);
    measured.push(letter);
    return letter === "\u{10ffff}" ? -1 : 1;
  },
  draw(bytes: number, count: number, _bold: boolean, canvas: number): number {
    const letter = lettersAt(bytes, count);
    drawn.push(letter);
    // One in color: blue at its left, and green that is half there at its right, multiplied by its alpha.
    if (letter === "🟩") {
      for (let y = 0; y < SYSTEM_SIZE / 2; y++) for (let x = 0; x < SYSTEM_SIZE / 2; x++) {
        const at = ((PEN_Y - 1 - y) * CANVAS_WIDTH + PEN_X + x) * 4, left = x < SYSTEM_SIZE / 4;
        mem.writeU8(canvas, at + 1, left ? 0 : 128);
        mem.writeU8(canvas, at + 2, left ? 255 : 0);
        mem.writeU8(canvas, at + 3, left ? 255 : 128);
      }
      return 2;
    }
    for (let y = 0; y < SYSTEM_SIZE / 2; y++) mem.fill(canvas + (PEN_Y - 1 - y) * CANVAS_WIDTH + PEN_X, 255, SYSTEM_SIZE / 2);
    return 1;
  },
};
beforeAll(() => { setSystemLetters(fake); });
afterAll(() => { setSystemLetters(undefined); });
function asked(work: () => void): string[] { measured.length = 0; drawn.length = 0; work(); return [...measured, "|", ...drawn]; }

// Where the lines of a text may end, its width in font sizes and its letters.
function pieces(text: string, white = 0): { parts: string[]; width: number; letters: number } {
  readyFace(0);
  const t = newText(), at = textTable + t * TEXT, bytes = new TextEncoder().encode(text), parts: string[] = [];
  measureText(t, text, 0, white);
  for (let p = 0, from = 0; p < mem.readI32(at, T_PIECES); p++) {
    const end = mem.readI32(pieceTable, (mem.readI32(at, T_FIRST) + p) * PIECE + P_END);
    parts.push(utf8.decode(bytes.subarray(from, end)));
    from = end;
  }
  return { parts, width: mem.readI32(at, T_WIDTH) / mem.readI32(faceTable + FACE_BYTES * 0, 12), letters: mem.readI32(at, T_LETTERS) };
}
interface Glyph { x: number; y: number; w: number; h: number }
function shown(words: string, css = "", again = false): { screen: Screen; glyphs: Glyph[]; count: number } {
  const screen = new Screen(jsx("div", { className: "t", children: words }), parse(`.t { position: absolute; left: 10px; top: 20px; font-size: 32px; line-height: 40px; color: #ff0000; ${css} }`), W, H, 1);
  screen.frame(16);
  if (again) renewSheet(false);
  const count = screen.paint(quads, 400), glyphs: Glyph[] = [];
  for (let i = 0; i < count; i++) {
    const q = quads + i * QUAD;
    if ((mem.readI32(q, Q_BITS) & 15) === Q_GLYPH) glyphs.push({ x: mem.readF32(q, 0), y: mem.readF32(q, 4), w: mem.readF32(q, 8), h: mem.readF32(q, 12) });
  }
  return { screen, glyphs, count };
}
// What is on the screen: the letter goes from x = 10 to 26, and its color changes at 18. INK: from the top.
function pixelsOf(words: string, css: string): { at: (x: number, y: number) => number[]; ink: number } {
  const { count } = shown(words, css, true), sheet = fillSheet({ width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight) });
  const data = rasterize(quads, count, W, H, sheet, [255, 255, 255]), at = (x: number, y: number): number[] => Array.from(data.subarray((y * W + x) * 4, (y * W + x) * 4 + 3));
  let ink = 0;
  while (ink < H && at(14, ink).every((v) => v === 255)) ink += 1;
  return { at, ink };
}
function near(got: number[], wanted: number[]): void { got.forEach((v, i) => { expect(Math.abs(v - wanted[i]!)).toBeLessThanOrEqual(2); }); }

test("the system is not asked for a letter that the faces have", () => {
  expect(asked(() => { shown("The quick brown fox: ação, ñ, ü, € → … — ★ “ok”?"); })).toEqual(["|"]);
});
// A face with a letter of its own, one em wide: the system is asked for the others of the text, and each is in its place.
test("a letter that only a font of the app has goes beside the ones of the system", () => {
  const metrics = fontFaceMetrics(0), wide = metrics.baseSize;
  registerAppFontFace("Own", 400, "normal", { metrics: { ...metrics, advances: [...metrics.advances, wide], tabularAdvances: [], outlines: metrics.outlines + "#" }, points: [0xe900], fallbackGlyphCount: 0, missingGlyphCount: 0 });
  let found: Glyph[] = [];
  expect(asked(() => { found = shown("a\ue900й\ue901a", "font-family: Own;").glyphs; })).toEqual(["й", "\ue901", "|", "й", "\ue901"]);
  const last = found[found.length - 1]!, first = found[0]!;
  expect(Math.abs(last.x - first.x - (pieces("a").width + 3) * 32)).toBeLessThanOrEqual(0.5);
  // The letters that were there before the face came are still where they were.
  expect(asked(() => { shown("aй"); })).toEqual(["|"]);
});
test("a letter is measured and drawn once, wherever it is", () => {
  expect(asked(() => { shown("жиж"); })).toEqual(["ж", "и", "|", "ж", "и"]);
  expect(asked(() => { shown("жи жи", "font-size: 12px;"); })).toEqual(["|"]);
});
test("what is measured is what is drawn", () => {
  const { width, letters } = pieces("aжa"), a = pieces("a").width, { glyphs } = shown("aжa");
  expect(letters).toBe(3);
  expect(width).toBeCloseTo(a * 2 + 1, 3);
  expect(glyphs.length).toBe(3);
  // Quads begin at a px, with the letter inside them at the half of one that is nearest.
  expect(Math.abs(glyphs[2]!.x - glyphs[0]!.x - (a + 1) * 32)).toBeLessThanOrEqual(0.5);
  // The ink, with the empty texel around it that keeps its edge soft.
  const texel = 32 / SYSTEM_SIZE;
  expect(glyphs[1]!.w).toBeCloseTo(16 + texel * 2, 3);
  expect(glyphs[1]!.h).toBeCloseTo(16 + texel * 2, 3);
});
test("the pixels of it are where its measure says", () => {
  // In a new sheet everything is taken there again, without asking the system.
  const said = asked(() => {
    const { screen, count } = shown("ж", "", true), sheet = fillSheet({ width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight) });
    const data = rasterize(quads, count, W, H, sheet, [255, 255, 255]), red = (x: number, y: number): boolean => data[(y * W + x) * 4 + 1]! < 20, all: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (red(x, y)) all.push(x, y);
    const xs = all.filter((_, i) => i % 2 === 0), ys = all.filter((_, i) => i % 2 === 1);
    expect([Math.min(...xs), Math.max(...xs), Math.max(...ys) - Math.min(...ys)]).toEqual([10, 25, 15]);
    expect(screen.width).toBe(W);
  });
  expect(said).toEqual(["|"]);
});
test("a sequence is one letter, by the rules the cursor of a field goes by", () => {
  for (const one of ["👨‍👩‍👧", "🇧🇷", "👍🏽", "❤️", "★\ufe0f", "ж\u0301"]) expect([one, pieces(one).letters, pieces(one).width]).toEqual([one, 1, 1]);
  expect(pieces("🇧🇷🇧🇷").letters).toBe(2);
});
test("a line may end beside an ideograph or an emoji, and not inside a word", () => {
  expect(pieces("日本語hello world").parts).toEqual(["日", "本", "語", "hello", " world"]);
  expect(pieces("привет мир").parts).toEqual(["привет", " мир"]);
  expect(pieces("ok👍ok").parts).toEqual(["ok", "👍", "ok"]);
  expect(pieces("「日本」、語。").parts).toEqual(["「日", "本」、", "語。"]);
  expect(pieces("a日-b").parts).toEqual(["a", "日-", "b"]);
});
test("the parts of a text take what the whole of it does", () => {
  const whole = pieces("日本a👍b語").width;
  expect(pieces("日本a").width + pieces("👍b語").width).toBeCloseTo(whole, 3);
});
test("a mark that nothing shows takes no room", () => { expect(pieces("a\u200d\u200e").width).toBeCloseTo(pieces("a").width, 3); });
test("the shadow of it is out of focus, from the same drawing", () => {
  const said = asked(() => {
    const { glyphs } = shown("ж", "text-shadow: 0 0 6px #0000ff;", true);
    expect(glyphs.length).toBe(2);
    expect(glyphs[0]!.w).toBeGreaterThan(glyphs[1]!.w + 10);
    expect((glyphs[0]!.x * 2 + glyphs[0]!.w) / 2).toBeCloseTo((glyphs[1]!.x * 2 + glyphs[1]!.w) / 2, 0);
    expect([copyCount, mem.readI32(copyTable, Y_STEP) > 0, mem.readI32(copyTable, COPY + Y_STEP)]).toEqual([2, true, 0]);
  });
  expect(said).toEqual(["|"]);
});
test("a letter in color has its own colors, in a sheet that the first one makes", () => {
  shown("ж");
  expect(colorHeight).toBe(0);
  const { at, ink } = pixelsOf("🟩", "");
  expect(colorHeight).toBeGreaterThan(0);
  near(at(14, ink + 8), [0, 0, 255]);
  near(at(22, ink + 8), [127, 255, 127]);
  near(at(30, ink + 8), [255, 255, 255]);
});
test("a letter in color fades with the color of the text", () => {
  const { at, ink } = pixelsOf("🟩", "color: rgba(255, 0, 0, 0.5);");
  near(at(14, ink + 8), [127, 127, 255]);
  near(at(22, ink + 8), [191, 255, 191]);
});
test("the shadow of a letter in color is its shape in the color of the shadow", () => {
  for (const css of ["text-shadow: 40px 0 0 #ff0000;", "text-shadow: 40px 0 0.1px #ff0000;", "text-shadow: 40px 0 1px #ff0000;"]) {
    const { at, ink } = pixelsOf("🟩", css);
    near(at(14, ink + 8), [0, 0, 255]);
    near(at(54, ink + 8), [255, 0, 0]);
    near(at(62, ink + 8), [255, 127, 127]);
  }
});
test("a filter changes a letter in color too", () => {
  const { at, ink } = pixelsOf("🟩", "filter: grayscale(1);"), [r, g, b] = at(14, ink + 8);
  expect([r === g, g === b, r! < 60]).toEqual([true, true, true]);
});
test("letters in color and letters of the faces are in the same line", () => {
  const { count } = shown("a🟩ж🟩"), kinds: number[] = [];
  for (let i = 0; i < count; i++) kinds.push(mem.readI32(quads + i * QUAD, Q_BITS) & 15);
  expect(kinds).toEqual([Q_GLYPH, Q_EMOJI, Q_GLYPH, Q_EMOJI]);
});
test("a script whose letters change with their neighbours, and a letter the system lacks, stay a question mark", () => {
  const mark = pieces("?").width;
  expect(asked(() => { for (const c of ["ש", "ع", "क"]) expect(pieces(c).width).toBeCloseTo(mark, 3); })).toEqual(["|"]);
  expect(pieces("\u{10ffff}").width).toBeCloseTo(mark, 3);
  expect(asked(() => { pieces("\u{10ffff}"); })).toEqual(["|"]);
});
test("with no system to ask, a letter that is not there is a question mark", () => {
  setSystemLetters(undefined);
  expect(pieces("Щ").width).toBeCloseTo(pieces("?").width, 3);
  setSystemLetters(fake);
  expect(systemMasks).not.toBe(0);
});

// The faces after the first have others before them in the table, where a wrong row of the kerning would read.
test("a control character is as wide as the `?` that stands for it, with the kerning of its neighbours", () => {
  const widthIn = (text: string, face: number): number => {
    const t = newText();
    readyFace(face);
    measureText(t, text, face, 0);
    return mem.readI32(textTable + t * TEXT, T_WIDTH);
  };
  const all = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));
  for (let face = 0; face < 6; face++) {
    expect(all.filter((after) => widthIn("a\u0001" + after, face) !== widthIn("a?" + after, face))).toEqual([]);
    expect(widthIn("AV\u007f", face)).toBe(widthIn("AV?", face));
  }
});
