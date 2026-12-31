// The files of one face, that `unicode-range` cuts in parts (as the stylesheets of Google Fonts), as one font: what bakes it, and the engine, know of one.
import type { GlyphOutline, TtfFont } from "./ttf-reader.ts";

export type PointRange = readonly [from: number, to: number];
export interface FontPart { font: TtfFont; ranges?: readonly PointRange[] }
const covers = (ranges: readonly PointRange[] | undefined, point: number): boolean => ranges === undefined || ranges.some(([from, to]) => point >= from && point <= to);

function scaled(outline: GlyphOutline | null, by: number): GlyphOutline | null {
  if (outline === null || by === 1) return outline;
  return {
    contours: outline.contours.map(({ x, y, on }) => ({ x: x.map((v) => v * by), y: y.map((v) => v * by), on })),
    xMin: outline.xMin * by, yMin: outline.yMin * by, xMax: outline.xMax * by, yMax: outline.yMax * by,
  };
}

/**
 * PARTS in the order of the stylesheet. A letter is of the last one that has it in its range and in its file. The height of the lines is that of the first
 * available font (CSS Fonts 4 §2.1.1): the last one whose range has the space, or the last of all.
 */
export function joinFonts(parts: readonly FontPart[]): TtfFont {
  const main = (parts.findLast((part) => covers(part.ranges, 32)) ?? parts[parts.length - 1]!).font;
  if (parts.length === 1 && parts[0]!.ranges === undefined) return main;
  const cmap = new Map<number, number>(), advances: number[] = [], firsts: number[] = [], units = parts.map(({ font }) => main.unitsPerEm / font.unitsPerEm);
  parts.forEach(({ font, ranges }, i) => {
    firsts.push(advances.length);
    for (const [point, glyph] of font.cmap) if (glyph !== 0 && covers(ranges, point)) cmap.set(point, advances.length + glyph);
    for (const advance of font.advances) advances.push(Math.round(advance * units[i]!));
  });
  const partOf = (glyph: number): number => firsts.findLastIndex((first) => first <= glyph);
  return {
    ...main, cmap, advances, numGlyphs: advances.length,
    pairKern: (left, right) => {
      const i = partOf(left), first = firsts[i]!;
      return partOf(right) === i ? Math.round(parts[i]!.font.pairKern(left - first, right - first) * units[i]!) : 0;
    },
    tabularGlyph: (glyph) => { const i = partOf(glyph), first = firsts[i]!; return first + parts[i]!.font.tabularGlyph(glyph - first); },
    // A name is an icon only of a part whose range has the letters of it.
    ligatures: () => {
      let required = false;
      const words = new Map<string, number>();
      parts.forEach(({ font, ranges }, i) => {
        const own = font.ligatures();
        for (const [word, glyph] of own.words) if ([...word].every((letter) => cmap.get(letter.codePointAt(0)!) === firsts[i]! + (font.cmap.get(letter.codePointAt(0)!) ?? -1))) { words.set(word, firsts[i]! + glyph); required ||= own.required; }
      });
      return { required, words };
    },
    glyphOutline: (glyph) => { const i = partOf(glyph); return scaled(parts[i]!.font.glyphOutline(glyph - firsts[i]!), units[i]!); },
  };
}
