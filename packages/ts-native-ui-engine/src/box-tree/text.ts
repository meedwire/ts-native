// Text as numbers. A text is measured once per (content, face) in font units, split where a line may break. Changing the
// font size, the width or the alignment never reads the characters again.
import "native:string";
import { mem } from "native:mem";
import { APP_FACE_FIRST_ID, appFaceCount, appFacePoints } from "../text/app-fonts";
import { TABULAR_FACE, fontFaceMetrics, spareFace } from "../text/faces";
import { letterEnd, partsBetween, pointAt, pointSize } from "../text/letters";
import { FONT_EXTRA_POINTS, fontTransliterateCodepoint } from "../text/translit";
import type { ParsedValue } from "@meedwire/ts-native-ui-css";
import { reserveRegion } from "./memory";
import { hasSystemLetters, systemLetter, systemWidth } from "./system-letters";
import { A_WHITE, FINE, PX, S_FACE, S_LINE, S_SIZE, S_SPACING, S_UP, field } from "./tables";

// TEXT: width without edge spaces, widest piece, pieces, first piece, leading space, bits, characters, room for pieces.
export const TEXT = 32;
export const T_WIDTH = 0, T_WIDEST = 4, T_PIECES = 8, T_FIRST = 12, T_LEAD = 16, T_BITS = 20, T_LETTERS = 24, T_ROOM = 28;
// LENT: a letter of it is of another face, whose line may be taller. SYSTEM: one is of the system.
export const TEXT_LEADS = 1, TEXT_TRAILS = 2, TEXT_BREAKS = 4, TEXT_LENT = 8, TEXT_SYSTEM = 16;
// PIECE: width, width of the space after it (0 = none, GLUED = a line only ends here when nothing else helps), end in bytes, letters
// (negative = a line break is forced after it) | the spaces after the first one << MORE_SPACES.
export const PIECE = 16;
export const P_WIDTH = 0, P_SPACE = 4, P_END = 8, P_LETTERS = 12;
export const GLUED = -1, MORE_SPACES = 20;
// White space: collapse and wrap; keep it all; keep and wrap; keep only line breaks. With it goes where a word may be cut: between any
// letters; only one that is wider than the line; the same, but its smallest width is that of a letter.
export const WHITE_NORMAL = 0, WHITE_PRE = 1, WHITE_PRE_WRAP = 2, WHITE_PRE_LINE = 3, WHITE_KIND = 3;
export const CUT_ALL = 4, CUT_WORD = 8, CUT_ANY = 12;

export const textTable = reserveRegion(1 << 25);
export const pieceTable = reserveRegion(1 << 27);
// What each record says, for whoever paints it.
export const textContent: string[] = [""];
let pieceTop = 0, textTop = 1, textFree = 0;
// Released runs of pieces, by the power of two of their room. The first piece of a run points to the next one.
const freePieces = reserveRegion(4096);

// A record for a text. Released ones are used again, with the room they had.
export function newText(): number {
  if (textFree === 0) { textTop += 1; textContent.push(""); return textTop - 1; }
  const t = textFree;
  textFree = mem.readI32(textTable, t * TEXT + T_WIDTH);
  return t;
}
export function freeText(t: number): void {
  mem.writeI32(textTable, t * TEXT + T_WIDTH, textFree);
  textFree = t;
}
function pieceClass(pieces: number): number {
  let k = 0;
  while ((1 << k) < pieces) k += 1;
  return k;
}
function newPieces(record: number, pieces: number): void {
  const old = mem.readI32(record, T_ROOM), k = pieceClass(pieces);
  if (old > 0) {
    const list = freePieces + pieceClass(old) * 4;
    mem.writeI32(pieceTable, mem.readI32(record, T_FIRST) * PIECE, mem.readI32(list, 0));
    mem.writeI32(list, 0, mem.readI32(record, T_FIRST) + 1);
  }
  let first = mem.readI32(freePieces, k * 4) - 1;
  if (first >= 0) mem.writeI32(freePieces, k * 4, mem.readI32(pieceTable, first * PIECE));
  else { first = pieceTop; pieceTop += 1 << k; }
  mem.writeI32(record, T_FIRST, first);
  mem.writeI32(record, T_ROOM, 1 << k);
}

export const PLAIN_GLYPHS = 384, FACE_BYTES = 32;
export const faceTable = reserveRegion(FACE_BYTES * 2048);
// The glyph of each point past those of `PLAIN_GLYPHS`, in two bytes; 0: no font has it. Those of FONT_EXTRA_POINTS come first and then, once for all
// the faces, those that only some font of the app has (`AppFontBake.points`). A point out of Unicode, that broken bytes may give, is in it too.
export const pointTable = reserveRegion(1 << 22);
export const glyphTable = reserveRegion(1 << 24);
// A byte per word of `glyphTable`: `spareFace` lends the letter, or no face has it and it is asked of the system. From 128 on the word of either is
// below zero (a row of the kerning is less than 128): a loop asks nothing about the letters that the face has. An ASCII letter is read as it is.
export const BORROWED = 1, NOT_OWN = 1 << 31;
const ABSENT = 2;
export const lentTable = reserveRegion(1 << 22);
// How many glyphs a face has words for, and the point of each from PLAIN_GLYPHS on.
export let glyphCount = 0;
const farPoints: number[] = [];
let glyphTop = 0;

// Where a letter that every face is asked for is in `advances`, that is also its place among the outlines: the `?` for one of no list.
const LISTED = PLAIN_GLYPHS + FONT_EXTRA_POINTS.length, OWN_SLOT = 191 + FONT_EXTRA_POINTS.length;
function listedSlot(g: number): number { return g >= 32 && g <= 126 ? g - 32 : g >= 160 && g <= 255 ? g - 65 : g >= PLAIN_GLYPHS && g < LISTED ? g - PLAIN_GLYPHS + 191 : QUESTION; }
// The same for a letter that a font of the app brings.
export function slotOf(face: number, g: number): number {
  const listed = listedSlot(g), own = listed !== QUESTION || g === 63 ? -1 : appFacePoints(face & (TABULAR_FACE - 1)).indexOf(g < PLAIN_GLYPHS ? g : farPoints[g - PLAIN_GLYPHS]!);
  return own < 0 ? listed : OWN_SLOT + own;
}
export const QUESTION = 31;

function addPoints(points: readonly number[]): void {
  for (const point of points) if (point >= PLAIN_GLYPHS && mem.readU16(pointTable, point * 2) === 0) { mem.writeU16(pointTable, point * 2, PLAIN_GLYPHS + farPoints.length); farPoints.push(point); }
  glyphCount = PLAIN_GLYPHS + farPoints.length;
}
function loadFace(face: number): void {
  // The fonts of an app are all there before its first text. In a test one may come later, with points of its own: the faces make room for them.
  const before = glyphCount;
  if (before === 0) addPoints(FONT_EXTRA_POINTS);
  for (let i = 0; i < appFaceCount(); i++) addPoints(appFacePoints(APP_FACE_FIRST_ID + i));
  if (before > 0 && glyphCount > before) for (let other = 0; other < 2048; other++) if (other !== face && mem.readI32(faceTable, other * FACE_BYTES + 12) !== 0) loadFace(other);
  const metrics = fontFaceMetrics(face), spare = fontFaceMetrics(spareFace(face)), at = faceTable + face * FACE_BYTES, first = glyphTop;
  for (let g = 0; g < glyphCount; g++) {
    const point = g < PLAIN_GLYPHS ? g : farPoints[g - PLAIN_GLYPHS]!;
    const slot = listedSlot(g), known = slot !== QUESTION || point === 63;
    const letter = fontTransliterateCodepoint(known ? point : 63);
    const own = metrics.advances[slot] ?? metrics.averageAdvance, theirs = own < 0 ? spare.advances[slot] ?? -1 : -1, lent = theirs >= 0;
    const advance = lent ? Math.round(theirs * metrics.baseSize / spare.baseSize) : own < 0 ? metrics.advances[QUESTION]! : own;
    // No kerning between letters of two faces.
    const row = lent ? 0 : metrics.kernFirst[letter] ?? 0, column = lent ? 0 : metrics.kernSecond[letter] ?? 0;
    const others = lent || !known || own < 0;
    if (others) mem.writeU8(lentTable, glyphTop, lent ? BORROWED : ABSENT);
    mem.writeI32(glyphTable, glyphTop * 4, (advance & 65535) | (column << 16) | (row << 24) | (others && g >= 128 ? NOT_OWN : 0));
    glyphTop += 1;
  }
  const points = appFacePoints(face & (TABULAR_FACE - 1));
  for (let i = 0; i < points.length; i++) {
    const point = points[i]!, word = first + (point < PLAIN_GLYPHS ? point : mem.readU16(pointTable, point * 2));
    mem.writeU8(lentTable, word, 0);
    mem.writeI32(glyphTable, word * 4, metrics.advances[OWN_SLOT + i]! & 65535);
  }
  if ((face & TABULAR_FACE) !== 0) for (let d = 0; d < 10; d++) mem.writeI32(glyphTable, (first + 48 + d) * 4, metrics.tabularAdvances[d]!);
  const kerns = glyphTop;
  for (const kern of metrics.kernMatrix) { mem.writeI32(glyphTable, glyphTop * 4, kern); glyphTop += 1; }
  if (metrics.kernMatrix.length === 0) glyphTop += 1;
  mem.writeI32(at, 0, first);
  mem.writeI32(at, 4, kerns);
  mem.writeI32(at, 8, metrics.kernColumns);
  mem.writeI32(at, 12, metrics.baseSize);
}

// What the system answers for the letters of a text that no face has, in their order. The loops that go over a text read it from here: they
// call nobody, so their sums stay in registers. LOAN: the bytes of the letter after its first code point, its width in units of the face (-1 = nobody has it), where a line
// may end (before it, after it), its slot, that for the painting becomes its INK (`lendInks`).
export const LOAN = 16, O_MORE = 0, O_WIDTH = 4, O_PARTS = 8, O_SLOT = 12;
const PARTS_BEFORE = 1, PARTS_AFTER = 2, LOANS = 1 << 26;
export const loanTable = reserveRegion(LOANS);
// How many there are.
export function askLetters(text: string, from: number, to: number, face: number): number {
  const at = faceTable + face * FACE_BYTES, first = mem.readI32(at, 0), base = mem.readI32(at, 12), length = text.byteLength;
  let before = 32, loan = loanTable, i = from;
  while (i < to) {
    const start = i, c = pointAt(text, i);
    i += pointSize(c);
    if (c >= 128 && isAbsent(c, first, text, i)) {
      const end = letterEnd(text, c, i), slot = systemLetter(text, start, c, end, face);
      mem.writeI32(loan, O_MORE, slot === 0 ? 0 : end - i);
      if (slot !== 0) i = end;
      mem.writeI32(loan, O_WIDTH, slot === 0 ? -1 : systemWidth(slot, base));
      mem.writeI32(loan, O_PARTS, (partsBetween(before, c) ? PARTS_BEFORE : 0) | (i < length && partsBetween(c, pointAt(text, i)) ? PARTS_AFTER : 0));
      mem.writeI32(loan, O_SLOT, slot);
      loan += LOAN;
    }
    before = c;
  }
  return (loan - loanTable) / LOAN;
}
// As the loops see it: no face has it, or U+FE0F after it says that it is an emoji. AT: where the code point ends.
function isAbsent(c: number, first: number, text: string, at: number): boolean {
  const g = c < PLAIN_GLYPHS ? c : mem.readU16(pointTable, c * 2);
  if (g === 0 || (c >= PLAIN_GLYPHS && at < text.byteLength && pointAt(text, at) === 0xfe0f)) return true;
  return mem.readU8(lentTable, first + g) === ABSENT;
}

// Every face a style names is loaded before a text of it is measured.
export function readyFace(face: number): void {
  if (mem.readI32(faceTable, face * FACE_BYTES + 12) === 0) loadFace(face);
}

export function letterWidth(face: number, code: number, size: number): number {
  const at = faceTable + face * FACE_BYTES;
  return (mem.readI32(glyphTable, (mem.readI32(at, 0) + code) * 4) & 65535) * size / mem.readI32(at, 12);
}

// What an app with a font of icons has more (`icon-words.ts`): what a style says of ligatures, the face of it, the text as that face shows it, and as it was written.
export interface IconWords {
  ligatures: (parent: number, said: ParsedValue | undefined, features: ParsedValue | undefined) => number;
  faceOf: (face: number, ligatures: number, spacing: number) => number;
  joined: (text: string, face: number) => string;
  apart: (text: string) => string;
}
export let iconWords: IconWords | undefined;
export function setIconWords(words: IconWords): void { iconWords = words; }
export function shownText(text: string, face: number): string { return iconWords === undefined ? text : iconWords.joined(text, face); }
export function writtenText(text: string): string { return iconWords === undefined ? text : iconWords.apart(text); }

// Measures `text` into the record `at`. Pieces go to the top of the table and stay there if they do not fit where they were.
export function measureText(at: number, written: string, face: number, white: number): void {
  const text = shownText(written, face);
  textContent[at] = text;
  const record = textTable + at * TEXT, own = faceTable + face * FACE_BYTES;
  if (scanText(record, text, own, white, hasSystemLetters() && text.byteLength * 8 < LOANS ? 0 : -1)) return;
  askLetters(text, 0, text.byteLength, face);
  scanText(record, text, own, white, loanTable);
}

const LETTERS = (1 << MORE_SPACES) - 1;
// The letters of a piece, and the spaces after it when it has any.
export function lettersOf(piece: number): number {
  const letters = mem.readI32(piece, P_LETTERS);
  return letters < 0 ? -1 - letters : letters & LETTERS;
}
export function spacesOf(piece: number): number {
  const letters = mem.readI32(piece, P_LETTERS);
  return mem.readI32(piece, P_SPACE) <= 0 ? 0 : letters < 0 ? 1 : 1 + (letters >> MORE_SPACES);
}
export function spaceOf(piece: number): number {
  const space = mem.readI32(piece, P_SPACE);
  return space < 0 ? 0 : space;
}
function isLetter(c: number): boolean { return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 192; }
function isDigit(c: number): boolean { return c >= 48 && c <= 57; }
// `word-break: break-all` treats letters and digits as ideographs; the punctuation keeps to the letter it goes with.
function partsAll(c: number, after: number): boolean { return (isLetter(c) || isDigit(c)) && (isLetter(after) || isDigit(after)); }

// After a letter: the line may end there, whatever the style says of cutting words.
const ENDS_HERE = -1;
// LOAN: what the system answered (`askLetters`), -1 = there is nobody to ask, 0 = it was not asked yet: false if it has to be.
function scanText(record: number, text: string, face: number, white: number, loans: number): boolean {
  const first = mem.readI32(face, 0);
  const glyphs = glyphTable + first * 4, kerns = glyphTable + mem.readI32(face, 4) * 4;
  const wide = mem.readI32(face, 8), length = text.byteLength, top = pieceTable + pieceTop * PIECE;
  const kind = white & WHITE_KIND, cuts = white & CUT_ANY, keepsBreaks = kind !== WHITE_NORMAL;
  // RUN: letters since a line could end. WHOLE: width of the pieces of a word that is only cut when it has to be.
  let i = 0, pieces = 0, letters = 0, word = 0, row = 0, total = 0, widest = 0, allLetters = 0, run = 0, whole = 0;
  let space = 0, spaces = 0, lead = 0, bits = 0, start = 0, last = 0, cut = cuts, loan = loans;
  while (i < length) {
    start = i;
    let c = text.byteAt(i), g = 0;
    i += 1;
    if (c >= 128) {
      if (c < 224) { c = ((c & 31) << 6) | (text.byteAt(i) & 63); i += 1; }
      else if (c < 240) { c = ((c & 15) << 12) | ((text.byteAt(i) & 63) << 6) | (text.byteAt(i + 1) & 63); i += 2; }
      else { c = ((c & 7) << 18) | ((text.byteAt(i) & 63) << 12) | ((text.byteAt(i + 1) & 63) << 6) | (text.byteAt(i + 2) & 63); i += 3; }
      if (c >= PLAIN_GLYPHS) {
        const far = mem.readU16(pointTable, c * 2);
        // U+FE0F: it is an emoji, whoever has it.
        if (far === 0 || (text.byteAt(i) === 0xef && text.byteAt(i + 1) === 0xb8 && text.byteAt(i + 2) === 0x8f)) g = NOT_OWN;
        c = far === 0 ? 63 : far;
      }
      const asked = g;
      g |= mem.readI32(glyphs, c * 4);
      if (g < 0) {
        g &= ~NOT_OWN;
        const lent = mem.readU8(lentTable, first + c);
        if (lent === BORROWED) bits |= TEXT_LENT;
        if (lent !== BORROWED || asked !== 0) {
          if (loan === 0) return false;
          if (loan > 0) {
            const width = mem.readI32(loan, O_WIDTH), parts = mem.readI32(loan, O_PARTS);
            if (width >= 0) {
              i += mem.readI32(loan, O_MORE) & 127;
              // It is a letter, and not the `?` that would be there.
              if (c === 63) c = PLAIN_GLYPHS;
              g = width & 65535;
              bits |= TEXT_SYSTEM;
              if (letters > 0 && (parts & PARTS_BEFORE) !== 0) {
                const piece = top + pieces * PIECE;
                mem.writeI32(piece, P_WIDTH, word); mem.writeI32(piece, P_SPACE, 0); mem.writeI32(piece, P_END, start); mem.writeI32(piece, P_LETTERS, letters);
                if (whole + word > widest) widest = whole + word;
                total += word;
                pieces += 1; allLetters += letters; word = 0; letters = 0; run = 0; whole = 0;
              }
              if ((parts & PARTS_AFTER) !== 0) cut = ENDS_HERE;
            }
            loan += LOAN;
          }
        }
      }
    } else {
      if (c <= 32 && (c === 32 || c === 10 || c === 9 || c === 13)) {
        if (c === 10 && keepsBreaks) {
          // The line ends here: the piece before it (maybe empty) carries the break. The spaces at the end of a line never make it too long.
          if (last === 1) {
            const before = top + (pieces - 1) * PIECE;
            if (kind !== WHITE_PRE_WRAP) mem.writeI32(before, P_SPACE, 0);
            mem.writeI32(before, P_END, start); mem.writeI32(before, P_LETTERS, -1 - (mem.readI32(before, P_LETTERS) & LETTERS));
          } else {
            const piece = top + pieces * PIECE;
            mem.writeI32(piece, P_WIDTH, word); mem.writeI32(piece, P_SPACE, 0); mem.writeI32(piece, P_END, start); mem.writeI32(piece, P_LETTERS, -1 - letters);
            pieces += 1;
          }
          if (whole + word > widest) widest = whole + word;
          allLetters += letters; word = 0; letters = 0; row = 0; space = 0; run = 0; whole = 0; last = 0;
          bits |= TEXT_BREAKS;
          continue;
        }
        if (kind === WHITE_PRE) c = 32;
        else if (kind === WHITE_PRE_WRAP) {
          // Every space counts, and the line may end after the last one.
          const g = mem.readI32(glyphs, 128);
          if (last === 0) {
            mem.writeI32(top, pieces * PIECE + P_WIDTH, word);
            if (whole + word > widest) widest = whole + word;
            pieces += 1; allLetters += letters; space = 0; spaces = 0;
          } else if (spaces < 2047) spaces += 1;
          const piece = top + (pieces - 1) * PIECE;
          space += (g & 65535) + mem.readI32(kerns, (row * wide + ((g >> 16) & 255)) * 4);
          if (last === 0) mem.writeI32(piece, P_LETTERS, letters); else mem.writeI32(piece, P_LETTERS, (mem.readI32(piece, P_LETTERS) & LETTERS) | (spaces << MORE_SPACES));
          mem.writeI32(piece, P_SPACE, space); mem.writeI32(piece, P_END, i);
          word = 0; letters = 0; run = 0; whole = 0; row = g >> 24;
          last = 1;
          continue;
        } else {
          if (letters > 0) {
            // The space closes the piece. The kerning with it and after it counts only while the next piece is on the line.
            const g = mem.readI32(glyphs, 128), piece = top + pieces * PIECE;
            space = (g & 65535) + mem.readI32(kerns, (row * wide + ((g >> 16) & 255)) * 4);
            mem.writeI32(piece, P_WIDTH, word); mem.writeI32(piece, P_SPACE, space); mem.writeI32(piece, P_END, start); mem.writeI32(piece, P_LETTERS, letters);
            if (whole + word > widest) widest = whole + word;
            pieces += 1; allLetters += letters; word = 0; letters = 0; run = 0; whole = 0; row = g >> 24;
            last = 1;
          } else if (pieces === 0) { lead = mem.readI32(glyphs, 128) & 65535; bits |= TEXT_LEADS; }
          continue;
        }
      }
      g = mem.readI32(glyphs, c * 4);
    }
    const kern = mem.readI32(kerns, (row * wide + ((g >> 16) & 255)) * 4);
    if (letters === 0 && last === 1) {
      const before = top + (pieces - 1) * PIECE;
      space += kern;
      mem.writeI32(before, P_SPACE, space);
      total += mem.readI32(before, P_WIDTH) + space;
      allLetters += 1 + spaces;
      word = g & 65535;
      last = 0;
    } else word += (g & 65535) + kern;
    letters += 1;
    run += 1;
    row = g >> 24;
    if (i < length && (cut !== 0 || ((c === 45 || c === 63) && run > 1))) {
      const after = text.byteAt(i), hyphen = (c === 45 || c === 63) && run > 1 && isLetter(after);
      if (hyphen || cut === ENDS_HERE || (cuts !== 0 && after > 32 && (cuts !== CUT_ALL || partsAll(c, after)))) {
        const piece = top + pieces * PIECE, free = hyphen || cut === ENDS_HERE || cuts === CUT_ALL;
        mem.writeI32(piece, P_WIDTH, word); mem.writeI32(piece, P_SPACE, free ? 0 : GLUED); mem.writeI32(piece, P_END, i); mem.writeI32(piece, P_LETTERS, letters);
        if (!free && cuts === CUT_WORD) whole += word;
        else { if (whole + word > widest) widest = whole + word; whole = 0; }
        if (free) run = 0;
        total += word;
        pieces += 1; allLetters += letters; word = 0; letters = 0;
      }
      cut = cuts;
    }
  }
  if (letters > 0) {
    const piece = top + pieces * PIECE;
    mem.writeI32(piece, P_WIDTH, word); mem.writeI32(piece, P_SPACE, 0); mem.writeI32(piece, P_END, length); mem.writeI32(piece, P_LETTERS, letters);
    if (whole + word > widest) widest = whole + word;
    total += word;
    pieces += 1; allLetters += letters;
  } else if (last === 1) {
    total += mem.readI32(top, (pieces - 1) * PIECE + P_WIDTH);
    bits |= TEXT_TRAILS;
    if (kind === WHITE_PRE_WRAP) allLetters += 1 + spaces;
  }
  if (keepsBreaks) total = longestLine(top, pieces, kind === WHITE_PRE_WRAP);
  // The pieces were written past the top of the table. A run that starts there is already in place.
  if (pieces > mem.readI32(record, T_ROOM)) newPieces(record, pieces);
  const own = pieceTable + mem.readI32(record, T_FIRST) * PIECE;
  if (own !== top) for (let b = 0; b < pieces * PIECE; b += 4) mem.writeI32(own, b, mem.readI32(top, b));
  mem.writeI32(record, T_WIDTH, total);
  mem.writeI32(record, T_WIDEST, widest);
  mem.writeI32(record, T_PIECES, pieces);
  mem.writeI32(record, T_LEAD, lead);
  mem.writeI32(record, T_BITS, bits);
  mem.writeI32(record, T_LETTERS, allLetters);
  return true;
}

// ENDS: the spaces at the end of a line count here, though they never make it too long.
function longestLine(first: number, pieces: number, ends: boolean): number {
  let line = 0, longest = 0;
  for (let p = 0; p < pieces; p++) {
    const at = first + p * PIECE;
    line += mem.readI32(at, P_WIDTH);
    if (line > longest) longest = line;
    line += spaceOf(at);
    if (mem.readI32(at, P_LETTERS) >= 0) continue;
    if (ends && line > longest) longest = line;
    line = 0;
  }
  return ends && line > longest ? line : longest;
}

// The line of a text with letters of `spareFace`, where `line-height` is `normal`: room for the letters of both. Above the baseline, and all.
export let lentUp = 0, lentTall = 0;
export function lentLine(style: number): void {
  const metrics = fontFaceMetrics(spareFace(mem.readI32(style, S_FACE))), scale = mem.readI32(style, S_SIZE) / FINE / metrics.baseSize;
  const gap = Math.round(metrics.lineGap * scale), above = Math.floor(gap / 2), own = mem.readI32(style, S_UP);
  const up = (Math.round(metrics.ascent * scale) + above) * PX, down = (Math.round(metrics.descent * scale) + gap - above) * PX;
  lentUp = Math.max(own, up);
  lentTall = lentUp + Math.max(mem.readI32(style, S_LINE) - own, down);
}

// Whether another face lends a letter of these pieces.
export function lentBetween(text: number, style: number, first: number, end: number): boolean {
  if (end <= first) return false;
  const words = textContent[text] ?? "", pieces = pieceTable + mem.readI32(textTable + text * TEXT, T_FIRST) * PIECE, to = mem.readI32(pieces, (end - 1) * PIECE + P_END);
  const glyphs = mem.readI32(faceTable, mem.readI32(style, S_FACE) * FACE_BYTES);
  let i = first === 0 ? 0 : mem.readI32(pieces, (first - 1) * PIECE + P_END);
  while (i < to) {
    let c = words.byteAt(i);
    i += 1;
    if (c < 128) continue;
    if (c < 224) { c = ((c & 31) << 6) | (words.byteAt(i) & 63); i += 1; }
    else if (c < 240) { c = ((c & 15) << 12) | ((words.byteAt(i) & 63) << 6) | (words.byteAt(i + 1) & 63); i += 2; }
    else { i += 3; continue; }
    if (c >= PLAIN_GLYPHS) {
      c = mem.readU16(pointTable, c * 2);
      if (c === 0) continue;
    }
    if (mem.readU8(lentTable, glyphs + c) === BORROWED) return true;
  }
  return false;
}

// Font units to lengths, rounded up to a whole unit as the browser does.
const FINER = FINE / PX;
export function textLength(units: number, letters: number, style: number): number {
  if (units === 0) return 0;
  const base = mem.readI32(faceTable, mem.readI32(style, S_FACE) * FACE_BYTES + 12);
  return Math.ceil((units * mem.readI32(style, S_SIZE) / base + letters * mem.readI32(style, S_SPACING)) / FINER - 1e-6);
}
// The ellipsis at the end of a line that is cut, and its record: the same for every face, as only its text is read.
export function dotsLength(style: number): number {
  const glyphs = mem.readI32(faceTable, mem.readI32(style, S_FACE) * FACE_BYTES);
  return textLength(mem.readI32(glyphTable, (glyphs + mem.readU16(pointTable, 0x2026 * 2)) * 4) & 65535, 1, style);
}
let dots = 0;
export function dotsText(face: number): number {
  if (dots === 0) { dots = newText(); measureText(dots, "\u2026", face, 0); }
  return dots;
}
// The widest word. With space between the letters it may be another one than the widest in font units.
export function widestWord(record: number, style: number): number {
  if (mem.readI32(style, S_SPACING) === 0) return textLength(mem.readI32(record, T_WIDEST), 0, style);
  let widest = 0, units = 0, letters = 0;
  const first = pieceTable + mem.readI32(record, T_FIRST) * PIECE, end = first + mem.readI32(record, T_PIECES) * PIECE;
  const whole = (field(style, A_WHITE) & CUT_ANY) === CUT_WORD;
  for (let piece = first; piece < end; piece += PIECE) {
    units += mem.readI32(piece, P_WIDTH);
    letters += lettersOf(piece);
    if (whole && mem.readI32(piece, P_SPACE) === GLUED) continue;
    const wide = textLength(units, letters, style);
    if (wide > widest) widest = wide;
    units = 0;
    letters = 0;
  }
  return widest;
}
