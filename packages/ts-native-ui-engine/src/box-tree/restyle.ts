// Gives an element and what is inside it the styles of another kind: a state came or went, or an animation moved on.
import { mem } from "native:mem";
import { isMadeName } from "./cascade";
import { BAR } from "./gauge";
import { cased, letterCases, madeTextStyle, nodeKinds, releaseExtra } from "./compose";
import { pictures } from "./pictures";
import { bareTextStyle, hintTextStyle, kindList, lineHintTextStyle, lineTextStyle, pictureStyle, type ComputedStyle, type StyleBook, type StyleKind } from "./styles";
import {
  F_CUTS, F_TABLE, F_KEEPS, F_YIELDS, PART_BITS, S_PART, RARE_CLAMP, RARE_NATURAL, RARE_TALL, rareOf, AUTO, N_H, N_W, N_X, N_Y, A_WHITE, B_ELEMENT, B_ESCAPES, B_LEARNED, B_MOVED, B_SHARED, B_SIZES, B_STALE, B_USED, F_ATOMIC, F_INLINE, N_BITS, N_EXTRA, N_SPAN, N_STYLE, N_TEXT, N_UP, NODE, S_FACE, S_FLAGS, S_INDENT, S_ORDER, STYLE,
  field, nodeTable, styleTable,
} from "./tables";
import { measureText, newText, shownText, textContent, writtenText } from "./text";

function numberOf(n: number): number { return (n - nodeTable) / NODE; }
export function kindOfNode(n: number): StyleKind { return kindList[mem.readI32(nodeKinds, numberOf(n) * 4)]!; }

// Whether two records lay out alike. The rest of a record is only painted.
export function sameLayout(s: number, t: number): boolean {
  for (let at = 0; at <= S_ORDER; at += 4) if (mem.readI32(s, at) !== mem.readI32(t, at)) return false;
  if ((mem.readI32(s, S_FLAGS) & F_TABLE) !== 0 && mem.readI32(s, S_PART) !== mem.readI32(t, S_PART)) return false;
  if ((mem.readI32(s, S_FLAGS) & F_CUTS) !== 0 && mem.readI32(rareOf(s), RARE_CLAMP) !== mem.readI32(rareOf(t), RARE_CLAMP)) return false;
  if ((mem.readI32(s, S_FLAGS) & F_YIELDS) !== 0 && mem.readI32(rareOf(s), RARE_NATURAL) !== mem.readI32(rareOf(t), RARE_NATURAL)) return false;
  if ((mem.readI32(s, S_FLAGS) & F_KEEPS) !== 0 && mem.readI32(rareOf(s), RARE_TALL) !== mem.readI32(rareOf(t), RARE_TALL)) return false;
  return mem.readI32(s, S_INDENT) === mem.readI32(t, S_INDENT);
}
// The style of a picture of an element whose own style is `to` now.
export function samePicture(from: ComputedStyle, was: number, to: ComputedStyle): number {
  for (const known of from.pictures) {
    if (known.id !== was) continue;
    if (known.picture < 0) return pictureStyle(to, known.picture, 0, 0, known.hintW, known.hintH);
    const picture = pictures[known.picture]!;
    return pictureStyle(to, known.picture, picture.width, picture.height, known.hintW, known.hintH);
  }
  return to.id;
}

// Without a position: an inline that is left without lines gets none from the layout.
export function unplace(n: number): void {
  mem.writeI32(n, N_X, 0);
  mem.writeI32(n, N_Y, 0);
  mem.writeI32(n, N_H, 0);
  mem.writeI32(n, N_W, AUTO);
}
// Whether it was a box of a table and is not that one any more: what it had outside its record says nothing to the other.
function leavesTable(s: number, t: number): boolean {
  return (mem.readI32(s, S_FLAGS) & F_TABLE) !== 0 && ((mem.readI32(t, S_FLAGS) & F_TABLE) === 0 || ((mem.readI32(s, S_PART) ^ mem.readI32(t, S_PART)) & PART_BITS) !== 0);
}
// Writes a style in a node. Returns whether it is laid out in another way.
export function writeStyle(n: number, style: number): boolean {
  const was = mem.readI32(n, N_STYLE);
  if (was === style) return false;
  const s = styleTable + was * STYLE, t = styleTable + style * STYLE, moves = !sameLayout(s, t), text = mem.readI32(n, N_TEXT);
  if (((mem.readI32(s, S_FLAGS) ^ mem.readI32(t, S_FLAGS)) & (F_INLINE | F_ATOMIC)) !== 0 || leavesTable(s, t)) {
    releaseExtra(n);
    mem.writeI32(n, N_EXTRA, 0);
    mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) & ~B_ESCAPES);
    unplace(n);
  }
  mem.writeI32(n, N_STYLE, style);
  if (!moves) { mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) & ~B_LEARNED); return false; }
  mem.writeI32(n, N_BITS, (mem.readI32(n, N_BITS) | B_STALE) & ~(B_SIZES | B_USED | B_LEARNED));
  if (text !== 0 && (mem.readI32(s, S_FACE) !== mem.readI32(t, S_FACE) || field(s, A_WHITE) !== field(t, A_WHITE))) {
    let own = text;
    if ((mem.readI32(n, N_BITS) & B_SHARED) !== 0) {
      own = newText();
      mem.writeI32(n, N_TEXT, own);
      mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) & ~B_SHARED);
      if (letterCases !== undefined) letterCases.move(text, own);
    }
    measureText(own, writtenText(textContent[text] ?? ""), mem.readI32(t, S_FACE), field(t, A_WHITE));
  }
  return true;
}
// Marks the boxes from `n` up to `top`, that has it inside: something in them is laid out in another way.
export function staleUpTo(n: number, top: number): void {
  for (let p = n; p > top; p -= mem.readI32(p, N_UP) * NODE) mem.writeI32(p, N_BITS, (mem.readI32(p, N_BITS) | B_STALE) & ~(B_SIZES | B_USED | B_LEARNED));
}
// What these boxes paint may go further than it did.
export function forgetInk(n: number, root: number): void {
  for (let p = n; ; p -= mem.readI32(p, N_UP) * NODE) {
    mem.writeI32(p, N_BITS, mem.readI32(p, N_BITS) & ~B_LEARNED);
    if (p <= root) return;
  }
}

// `n` and what is inside it, from its kind to another one. The nodes that are laid out in another way go to `moved`, a box before those in it.
// The <li> that a style gave a marker and that have no box for it (`compose.ts` makes none for `list-style: none`), found by who numbers
// the lists (`ordinals.ts`).
export const unmarked: number[] = [];
export type Restyled = (n: number, to: StyleKind, end: number) => void;
let restyled: Restyled | undefined;
export function setRestyled(by: Restyled): void { restyled = by; }
export function restyle(book: StyleBook, n: number, to: StyleKind, moved: number[]): void {
  const from = kindOfNode(n), was = mem.readI32(n, N_STYLE), end = n + mem.readI32(n, N_SPAN) * NODE;
  if (from === to || (mem.readI32(n, N_BITS) & B_MOVED) !== 0) return;
  mem.writeI32(nodeKinds, numberOf(n) * 4, to.at);
  const moves = writeStyle(n, from.style.pictures.length === 0 ? to.style.id : samePicture(from.style, was, to.style));
  if ((letterCases !== undefined && recased(n, from.style, to.style)) || moves) moved.push(n);
  if (restyled !== undefined) restyled(n, to, end);
  if (to.node.tagName !== BAR && isMadeName(to.node.tagName)) { if (n + NODE < end) restyleMade(book, n + NODE, to, moved); return; }
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    if ((mem.readI32(c, N_BITS) & B_ELEMENT) !== 0) {
      const kind = kindOfNode(c);
      restyle(book, c, book.kindLike(kind, to, kind.node.stateBits ?? 0), moved);
      continue;
    }
    if ((mem.readI32(c, N_BITS) & B_MOVED) === 0) restyleText(c, from.style, to.style, moved);
  }
}
// The text of a box that an element makes: with another style it may say something else.
function restyleMade(book: StyleBook, c: number, to: StyleKind, moved: number[]): void {
  const text = book.madeText(to), shown = cased(text, to.style.letterCase), moves = writeStyle(c, madeTextStyle(book, to, text));
  if (reletter(c, shown, to.style.face, to.style.white) || moves) moved.push(c);
}
function recased(n: number, from: ComputedStyle, to: ComputedStyle): boolean { return letterCases !== undefined && letterCases.recased(n, from, to); }
// Other letters in a node. Returns whether they are others.
export function reletter(c: number, shown: string, face: number, white: number): boolean {
  let own = mem.readI32(c, N_TEXT);
  if (textContent[own] === shownText(shown, face)) return false;
  if ((mem.readI32(c, N_BITS) & B_SHARED) !== 0) { own = newText(); mem.writeI32(c, N_TEXT, own); }
  mem.writeI32(c, N_BITS, (mem.readI32(c, N_BITS) | B_STALE) & ~(B_SHARED | B_SIZES | B_USED | B_LEARNED));
  measureText(own, shown, face, white);
  return true;
}
// The same for a text directly in it. What is neither only takes room, and has a style of its own.
export function restyleText(c: number, from: ComputedStyle, to: ComputedStyle, moved: number[]): void {
  const style = mem.readI32(c, N_STYLE), next = style === from.lineStyle ? lineTextStyle(to) : style === from.lineHintStyle ? lineHintTextStyle(to)
    : style === from.textStyle ? bareTextStyle(to) : style === from.hintStyle ? hintTextStyle(to) : -1;
  if (next < 0) return;
  const moves = writeStyle(c, next);
  if ((letterCases !== undefined && recased(c, from, to)) || moves) moved.push(c);
}
