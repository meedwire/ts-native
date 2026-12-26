// What a code point is to the letters around it: the rules of UAX #29 (what a person sees as one letter) and of UAX #14 (where a line may end),
// in what they say of the text that people write. Hangul in jamo and the marks of India that take room are not in them.
import "native:string";

// Goes with the letter before it: marks, the tone of a skin, the choice between text and emoji, tags.
export function extendsLetter(c: number): boolean {
  if (c < 0x300) return false;
  if (c <= 0x36f) return true;
  if (c >= 0x483 && c <= 0x489) return true;
  if (c >= 0x591 && c <= 0x5bd) return true;
  if (c === 0x5bf || c === 0x5c1 || c === 0x5c2 || c === 0x5c4 || c === 0x5c5 || c === 0x5c7) return true;
  if (c >= 0x610 && c <= 0x61a) return true;
  if (c >= 0x64b && c <= 0x65f) return true;
  if (c === 0x670) return true;
  if (c >= 0x6d6 && c <= 0x6dc) return true;
  if (c >= 0x6df && c <= 0x6e4) return true;
  if (c === 0x6e7 || c === 0x6e8) return true;
  if (c >= 0x6ea && c <= 0x6ed) return true;
  if (c >= 0x900 && c <= 0x902) return true;
  if (c === 0x93a || c === 0x93c) return true;
  if (c >= 0x941 && c <= 0x948) return true;
  if (c === 0x94d) return true;
  if (c >= 0x951 && c <= 0x957) return true;
  if (c === 0xe31) return true;
  if (c >= 0xe34 && c <= 0xe3a) return true;
  if (c >= 0xe47 && c <= 0xe4e) return true;
  if (c >= 0x1ab0 && c <= 0x1aff) return true;
  if (c >= 0x1dc0 && c <= 0x1dff) return true;
  if (c === 0x200c) return true;
  if (c >= 0x20d0 && c <= 0x20ff) return true;
  if (c >= 0x302a && c <= 0x302f) return true;
  if (c === 0x3099 || c === 0x309a) return true;
  if (c >= 0xfe00 && c <= 0xfe0f) return true;
  if (c >= 0xfe20 && c <= 0xfe2f) return true;
  if (c >= 0x1f3fb && c <= 0x1f3ff) return true;
  if (c >= 0xe0020 && c <= 0xe007f) return true;
  return c >= 0xe0100 && c <= 0xe01ef;
}

// Two of them are a flag.
export function isRegional(c: number): boolean { return c >= 0x1f1e6 && c <= 0x1f1ff; }

// Extended_Pictographic, by the blocks of the emoji and the symbols: what U+200D joins.
export function isPictographic(c: number): boolean {
  if (c < 0xa9) return false;
  if (c === 0xa9 || c === 0xae || c === 0x203c || c === 0x2049 || c === 0x2122 || c === 0x2139) return true;
  if (c >= 0x2194 && c <= 0x21aa) return true;
  if (c >= 0x231a && c <= 0x23ff) return true;
  if (c === 0x24c2) return true;
  if (c >= 0x25aa && c <= 0x25fe) return true;
  if (c >= 0x2600 && c <= 0x27bf) return true;
  if (c === 0x2934 || c === 0x2935) return true;
  if (c >= 0x2b05 && c <= 0x2b55) return true;
  if (c === 0x3030 || c === 0x303d || c === 0x3297 || c === 0x3299) return true;
  return c >= 0x1f000 && c <= 0x1faff && !isRegional(c);
}

// The code point at a byte of a text, and the bytes one takes.
export function pointAt(text: string, at: number): number {
  const c = text.byteAt(at);
  if (c < 128) return c;
  if (c < 224) return ((c & 31) << 6) | (text.byteAt(at + 1) & 63);
  if (c < 240) return ((c & 15) << 12) | ((text.byteAt(at + 1) & 63) << 6) | (text.byteAt(at + 2) & 63);
  return ((c & 7) << 18) | ((text.byteAt(at + 1) & 63) << 12) | ((text.byteAt(at + 2) & 63) << 6) | (text.byteAt(at + 3) & 63);
}
export function pointSize(c: number): number { return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
// Where the letter ends whose first code point, FIRST, ends at AT. No emoji has more than MOST bytes after it: a text made to have no end stops there.
const MOST = 60;
export function letterEnd(text: string, first: number, at: number): number {
  const length = text.byteLength, stop = length < at + MOST ? length : at + MOST, joins = isPictographic(first);
  let end = at;
  if (isRegional(first) && end < stop && isRegional(pointAt(text, end))) end += 4;
  while (end < stop) {
    const next = pointAt(text, end);
    if (next !== 0x200d && !extendsLetter(next)) break;
    end += pointSize(next);
    if (next !== 0x200d || !joins || end >= stop) continue;
    const joined = pointAt(text, end);
    if (isPictographic(joined)) end += pointSize(joined);
  }
  return end;
}

// Takes no room and shows nothing: controls, joiners, directions, and what chooses between text and emoji.
export function isHidden(c: number): boolean {
  return c < 0xa0 || c === 0xad || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2060 && c <= 0x206f) || (c >= 0xfe00 && c <= 0xfe0f) || c === 0xfeff || (c >= 0xe0000 && c < 0xe1000);
}
// Of a script whose letters change with the ones beside them, or that goes from right to left: one letter by itself would be wrong.
export function needsNeighbours(c: number): boolean {
  return (c >= 0x590 && c < 0xe00) || (c >= 0x1000 && c < 0x10a0) || (c >= 0x1780 && c < 0x1800) || (c >= 0x1800 && c < 0x18b0) || (c >= 0xfb1d && c < 0xfe00) || (c >= 0xfe70 && c < 0xff00)
    || (c >= 0x10800 && c < 0x11000) || (c >= 0x1e800 && c < 0x1f000);
}

// A line may end on both sides of these.
function isIdeograph(c: number): boolean {
  return (c >= 0x2e80 && c < 0xa4d0) || (c >= 0xac00 && c < 0xd7a4) || (c >= 0xf900 && c < 0xfb00) || (c >= 0xfe30 && c < 0xfe50) || (c >= 0xff00 && c < 0xffe7) || (c >= 0x20000 && c < 0x40000)
    || isRegional(c) || (c >= 0x231a && isPictographic(c));
}
const SHUTS = "!%),./:;?]}\"'-|\u00a0»\u2010\u2011\u2012\u2013\u2014\u2018\u2019\u201c\u201d\u2025\u2026\u2060\ufeff\u200b、。々〻〉》」』】〕〗〙〛〜〝〞〟ぁぃぅぇぉっゃゅょゎゕゖ゛゜ゝゞ゠ァィゥェォッャュョヮヵヶ・ーヽヾ！％），．：；？］｝｠｡｣､･";
const OPENS = "([{\"'$+\\\u00a0«£¥±№\u2018\u201a\u201c\u201e\u2060\ufeff〈《「『【〔〖〘〚〝＄（［｛｟｢￡￥";
function pointsOf(text: string): number[] {
  const points: number[] = [];
  for (let i = 0; i < text.byteLength; i += pointSize(points[points.length - 1]!)) points.push(pointAt(text, i));
  return points;
}
const shuts = pointsOf(SHUTS), opens = pointsOf(OPENS);
// Whether a line may end between two letters with no space between them, because one of them is an ideograph or an emoji.
export function partsBetween(a: number, b: number): boolean {
  if (b <= 32) return false;
  if (a === 0x200b) return true;
  return (isIdeograph(a) || isIdeograph(b)) && !(b >= 0x31f0 && b < 0x3200) && shuts.indexOf(b) < 0 && opens.indexOf(a) < 0;
}
