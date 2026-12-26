// The letters that no font of the app has, by CoreText (`ts-native-ui-engine/box-tree/system-letters`). A letter is a line of its own: the
// system picks the font that has it, puts the marks in their places and makes one drawing of a sequence.
import { foreign } from "native:ffi";
import type { f64, i32, isize, ptr, u32, u8, usize, utf8 } from "native:ffi";
import { framework } from "native:link";
import { mem } from "native:mem";
import { CANVAS_HEIGHT, CANVAS_WIDTH, PEN_X, PEN_Y, SYSTEM_SIZE, type SystemLetters } from "@meedwire/ts-native-ui-engine/box-tree/system-letters";

framework("CoreFoundation");
framework("CoreGraphics");
framework("CoreText");
const system = foreign.lib("c");
const release = system.fn<(object: usize) => void>("CFRelease");
const stringOf = system.fn<(allocator: usize, bytes: ptr, count: usize, encoding: u32, external: u8) => usize>("CFStringCreateWithBytes");
const constantString = system.fn<(allocator: usize, text: utf8, encoding: u32) => usize>("CFStringCreateWithCString");
const lengthOf = system.fn<(text: usize) => usize>("CFStringGetLength");
const equal = system.fn<(a: usize, b: usize) => u8>("CFEqual");
const newWords = system.fn<(allocator: usize, capacity: usize) => usize>("CFAttributedStringCreateMutable");
// A CFRange goes as two words.
const putWords = system.fn<(words: usize, at: usize, length: usize, text: usize) => void>("CFAttributedStringReplaceString");
const mark = system.fn<(words: usize, at: usize, length: usize, name: usize, value: usize) => void>("CFAttributedStringSetAttribute");
const systemFont = system.fn<(kind: u32, size: f64, language: usize) => usize>("CTFontCreateUIFontForLanguage");
const fontFor = system.fn<(font: usize, text: usize, at: usize, length: usize) => usize>("CTFontCreateForString");
const nameOf = system.fn<(font: usize) => usize>("CTFontCopyPostScriptName");
const traitsOf = system.fn<(font: usize) => u32>("CTFontGetSymbolicTraits");
const newLine = system.fn<(words: usize) => usize>("CTLineCreateWithAttributedString");
const widthOf = system.fn<(line: usize, up: usize, down: usize, gap: usize) => f64>("CTLineGetTypographicBounds");
const drawLine = system.fn<(line: usize, context: usize) => void>("CTLineDraw");
const newContext = system.fn<(data: ptr, width: usize, height: usize, bits: usize, row: usize, space: usize, info: u32) => usize>("CGBitmapContextCreate");
const namedSpace = system.fn<(name: usize) => usize>("CGColorSpaceCreateWithName");
const movePen = system.fn<(context: usize, x: f64, y: f64) => void>("CGContextSetTextPosition");
const smooth = system.fn<(context: usize, on: i32) => void>("CGContextSetShouldSmoothFonts");
const symbol = system.fn<(library: isize, name: utf8) => ptr>("dlsym");

const UTF8 = 0x08000100, REGULAR = 2, EMPHASIZED = 3, ALPHA_ONLY = 7, ALPHA_LAST = 1, OWN_COLORS = 1 << 13, EVERYWHERE = -2;

export function macLetters(): SystemLetters {
  // NOBODY: the font that draws a box for what no other has. All of it waits for the first letter: most apps have none.
  let regular = 0, emphasized = 0, nobody = 0, fontMark = 0, colors = 0;
  // Of the last line: its font has drawings with colors of their own.
  let colored = false;
  function begin(): void {
    regular = systemFont(REGULAR, SYSTEM_SIZE, 0);
    emphasized = systemFont(EMPHASIZED, SYSTEM_SIZE, 0);
    nobody = constantString(0, "LastResort", UTF8);
    fontMark = mem.readUsize(symbol(EVERYWHERE, "kCTFontAttributeName"), 0);
    colors = namedSpace(mem.readUsize(symbol(EVERYWHERE, "kCGColorSpaceSRGB"), 0));
  }
  // 0: no font has it.
  function lineOf(bytes: number, count: number, bold: boolean): number {
    if (regular === 0) begin();
    const text = stringOf(0, bytes, count, UTF8, 0);
    if (text === 0) return 0;
    const length = lengthOf(text), base = bold ? emphasized : regular, font = fontFor(base, text, 0, length), name = nameOf(font);
    let line = 0;
    colored = (traitsOf(font) & OWN_COLORS) !== 0;
    if (equal(name, nobody) === 0) {
      const words = newWords(0, 0);
      putWords(words, 0, 0, text);
      mark(words, 0, length, fontMark, font);
      line = newLine(words);
      release(words);
    }
    release(name);
    release(font);
    release(text);
    return line;
  }
  return {
    measure: (bytes: number, count: number, bold: boolean): number => {
      const line = lineOf(bytes, count, bold);
      if (line === 0) return -1;
      const width = widthOf(line, 0, 0, 0);
      release(line);
      return width / SYSTEM_SIZE;
    },
    draw: (bytes: number, count: number, bold: boolean, canvas: number): number => {
      const line = lineOf(bytes, count, bold);
      if (line === 0) return 0;
      const context = colored
        ? newContext(canvas, CANVAS_WIDTH, CANVAS_HEIGHT, 8, CANVAS_WIDTH * 4, colors, ALPHA_LAST)
        : newContext(canvas, CANVAS_WIDTH, CANVAS_HEIGHT, 8, CANVAS_WIDTH, 0, ALPHA_ONLY);
      smooth(context, 0);
      // Up is positive here.
      movePen(context, PEN_X, CANVAS_HEIGHT - PEN_Y);
      drawLine(line, context);
      release(context);
      release(line);
      return colored ? 2 : 1;
    },
  };
}
