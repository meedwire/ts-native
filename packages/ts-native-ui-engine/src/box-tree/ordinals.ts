// The numbers of the lists, written in the marker boxes that `compose.ts` makes: what an item says depends on those before it, so they are
// gone through together, when items were written or left.
import { mem } from "native:mem";
import { attributeText, attributeOn, type UIElement } from "@meedwire/ts-native-ui";
import { LIST_STYLES, tagStyle, type SelectorNode } from "@meedwire/ts-native-ui-css";
import { C_LIST_POSITION, C_LIST_STYLE, addDefaults, declarationEntries, uaRules, type CascadeEntry, type CascadeValues } from "./cascade";
import { nodeKinds, setListItems, type Composer } from "./compose";
import { BAR, ITEM_MARKER, LIST_CIRCLE, LIST_DISC, LIST_INSIDE, LIST_LOWER_ALPHA, LIST_LOWER_ROMAN, LIST_NONE, LIST_NUMBERED, LIST_UPPER_ALPHA, LIST_UPPER_ROMAN, LIST_ZERO, numberIn, partRules } from "./gauge";
import { isMade } from "./leaving";
import { kindOfNode, setRestyled, unmarked } from "./restyle";
import { setListStyle, type ComputedStyle, type StyleKind, wordOf } from "./styles";
import { P_ELEMENT, P_LIST, P_PAGE, addressOf, setNumbering, writeAgain, type Place, type Tree } from "./tree";
import { textContent, measureText } from "./text";
import { B_ELEMENT, B_LEAVING, N_BITS, N_SPAN, N_TEXT, N_UP, NODE, nodeTable } from "./tables";

// Only an app with a list takes this file.
export function useLists(): void {
  setListItems(namedItem, markItem);
  setListStyle(listStyleOf);
  setRestyled(noteUnmarked);
  setNumbering(numberLists, markersWanted);
  if (!partRules.includes(itemRules)) partRules.push(itemRules);
  addDefaults(LIST_STYLES);
}

// The `type` of a list or of an item, as the style it asks for.
function listType(tag: string, type: string): string {
  // Only `<ol>` and `<li>` take `type`.
  if (tag === "ul" || tag === "menu") return "";
  return type === "1" ? "decimal" : type === "a" ? "lower-alpha" : type === "A" ? "upper-alpha" : type === "i" ? "lower-roman" : type === "I" ? "upper-roman" : tag === "li" && (type === "disc" || type === "circle" || type === "square") ? type : "";
}
// What the sheet of the browser calls a list or an item.
function namedItem(e: UIElement, tag: string, above: SelectorNode): string {
  if (tag !== "ul" && tag !== "ol" && tag !== "menu" && tag !== "li") return "";
  let lists = 0;
  if (tag !== "li") for (let up: SelectorNode | undefined = above; up !== undefined && lists < 2; up = up.parent) if (up.tagName === "ul" || up.tagName === "ol" || up.tagName === "menu") lists += 1;
  const type = listType(tag, attributeText(e, "type")), depth = lists === 0 ? "" : tag === "ol" || lists === 1 ? "-in" : "-deep";
  const item = type.length > 0 ? `${tag}${depth}=${type}` : tag + depth;
  return attributeOn(e, "hidden") ? "hidden " + item : item;
}
// A list item has a box for its marker when its style shows one.
function markItem(composer: Composer, e: UIElement, at: number, kind: StyleKind): number {
  const counted = kind.style.item;
  if (e.tagName !== "li" || counted < 0 || ((counted & ~LIST_INSIDE) === LIST_NONE && !composer.everyMarker)) return -1;
  const own = composer.book.kindFor(kind, BAR, ITEM_MARKER, "", "", 0), box = composer.newNode(own.style.id, at, B_ELEMENT);
  mem.writeI32(nodeKinds, (box - nodeTable) / NODE * 4, own.at);
  // A number is written when the whole list is there, in a node of its own: what is out of the flow holds no text itself. A shape has
  // nothing to say.
  if ((counted & ~LIST_INSIDE) >= LIST_NUMBERED) composer.text(" ", box, own.style);
  composer.finish(box, false);
  composer.marked = true;
  return own.style.outside ? 1 : 0;
}
function noteUnmarked(n: number, to: StyleKind, end: number): void {
  if (to.style.item >= 0 && (to.style.item & ~LIST_INSIDE) !== LIST_NONE && to.node.tagName === "li"
    && !(n + NODE < end && (mem.readI32(n + NODE, N_BITS) & B_ELEMENT) !== 0 && kindOfNode(n + NODE).node.defaultsName === ITEM_MARKER)) unmarked.push((n - nodeTable) / NODE);
}
// What holds an <li> that a style gave a marker, and that has no box for it, is written again; from then on each <li> gets its box.
function markersWanted(tree: Tree, from: number, start: number): void {
  if (unmarked.length === 0) return;
  tree.composer.everyMarker = true;
  for (const found of unmarked) {
    // One found while new nodes were written is where they went.
    const node = found >= from ? found - from + start : found;
    let around: Place | undefined = undefined;
    for (const place of tree.places) if (place.kind !== P_ELEMENT && place.node <= node && node < place.node + place.count) around = place;
    if (around === undefined) continue;
    if (around.kind === P_PAGE || around.kind === P_LIST) around.content = around.source;
    else if (tree.composer.plain) around.changed = true;
    writeAgain(around);
  }
  unmarked.length = 0;
}

const LIST_TYPES = "none disc circle square decimal decimal-leading-zero lower-alpha upper-alpha lower-roman upper-roman lower-latin upper-latin".split(" ");
function listStyleOf(v: CascadeValues, parent: number): number {
  const type = wordOf(v.get(C_LIST_STYLE)), position = wordOf(v.get(C_LIST_POSITION));
  let out = parent;
  if (type === "initial") out = (out & LIST_INSIDE) | LIST_DISC;
  else if (type !== "" && type !== "inherit" && type !== "unset") {
    const at = type === "lower-latin" ? LIST_LOWER_ALPHA : type === "upper-latin" ? LIST_UPPER_ALPHA : LIST_TYPES.indexOf(type);
    out = (out & LIST_INSIDE) | (at < 0 ? LIST_DISC : at);
  }
  if (position === "inside") out |= LIST_INSIDE;
  else if (position === "outside" || position === "initial") out &= ~LIST_INSIDE;
  return out;
}

// The marker of a list item, or nothing: a number, which is written below, or a shape of 0.31em, 0.33em before the text or starting the
// line. Chrome's is in the middle of the line.
function itemRules(name: string, holder: SelectorNode, said: CascadeValues, item: ComputedStyle): CascadeEntry[] | undefined {
  if (name !== ITEM_MARKER) return undefined;
  const type = item.item < 0 ? LIST_NONE : item.item & ~LIST_INSIDE;
  if (type === LIST_NONE) return declarationEntries("display:none");
  const inside = (item.item & LIST_INSIDE) !== 0;
  if (type >= LIST_NUMBERED) return uaRules(inside ? "li-number-in" : "li-number");
  const shape = type === LIST_DISC ? "li-disc" : type === LIST_CIRCLE ? "li-circle" : "li-square";
  if (inside) {
    // What Chrome takes of the line for a shape inside it, from the ascent of the font (that of Roboto); the text starts after it.
    const ascent = Math.round(item.fontSize * 1.048), advance = item.fontSize + Math.floor((Math.floor(ascent * 2 / 3) + 1) / 2) + 1;
    return declarationEntries(`${tagStyle("li-shape-in")}${tagStyle(shape)}margin-right:${advance - item.fontSize * 0.31}px`);
  }
  return declarationEntries(`${tagStyle("li-shape")}${tagStyle(shape)}margin-top:${Math.max(0, Math.round(item.line / 2 - item.fontSize * 0.125))}px`);
}

const ROMAN_VALUES: number[] = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
const ROMAN_LETTERS: string[] = ["m", "cm", "d", "cd", "c", "xc", "l", "xl", "x", "ix", "v", "iv", "i"];

// What the marker of the item `n` says. A number that the letters cannot say is in digits.
export function ordinalText(n: number, type: number): string {
  if (type === LIST_ZERO && n > -10 && n < 10) return (n < 0 ? "-0" + (0 - n) : "0" + n) + ". ";
  if ((type === LIST_LOWER_ALPHA || type === LIST_UPPER_ALPHA) && n >= 1) {
    let out = "", rest = n;
    while (rest > 0) {
      rest -= 1;
      out = String.fromCharCode((type === LIST_LOWER_ALPHA ? 97 : 65) + rest % 26) + out;
      rest = Math.floor(rest / 26);
    }
    return out + ". ";
  }
  if ((type === LIST_LOWER_ROMAN || type === LIST_UPPER_ROMAN) && n >= 1 && n <= 3999) {
    let out = "", rest = n;
    for (let i = 0; i < ROMAN_VALUES.length; i++) while (rest >= ROMAN_VALUES[i]!) { out += ROMAN_LETTERS[i]!; rest -= ROMAN_VALUES[i]!; }
    return (type === LIST_UPPER_ROMAN ? out.toUpperCase() : out) + ". ";
  }
  return n + ". ";
}

// Writes the numbers that changed, and adds to `touched` the nodes to lay out again.
function numberLists(tree: Tree, touched: number[]): void {
  let kept = 0;
  tree.composer.marked = false;
  for (const place of tree.numbered) {
    if (place.gone || place.element === undefined) continue;
    tree.numbered[kept] = place;
    kept += 1;
    const list = addressOf(place.node);
    let before = 0, all = -1;
    for (const virtual of tree.lists) {
      const at = addressOf(virtual.node), rows = virtual.rows;
      if (rows !== undefined && at - mem.readI32(at, N_UP) * NODE === list) { before = rows.start; all = rows.content.rowKeys.length; }
    }
    for (const node of numberList(list, place.element, before, all, (item) => tree.placeOf(item)?.element)) touched.push(node);
  }
  tree.numbered.length = kept;
}

const isItem = (c: number): boolean => (mem.readI32(c, N_BITS) & (B_ELEMENT | B_LEAVING)) === B_ELEMENT && !isMade(c) && kindOfNode(c).style.item >= 0;

// The items directly in the list at `list`, numbered: BEFORE are those of a virtual list that do not exist before the first one, and ALL how
// many it has in all. `saidBy` is the element of an item with a `value`. Returns the text nodes that say another thing now.
export function numberList(list: number, element: UIElement, before: number, all: number, saidBy: (item: number) => UIElement | undefined): number[] {
  const end = list + mem.readI32(list, N_SPAN) * NODE, reversed = attributeOn(element, "reversed"), step = reversed ? -1 : 1, changed: number[] = [];
  let count = all;
  if (reversed && count < 0) { count = 0; for (let c = list + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) if (isItem(c)) count += 1; }
  let next = Math.trunc(numberIn(attributeText(element, "start"), reversed ? count : 1)) + step * before;
  for (let c = list + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    if (!isItem(c)) continue;
    const item = saidBy((c - nodeTable) / NODE), here = item === undefined ? next : Math.trunc(numberIn(attributeText(item, "value"), next));
    next = here + step;
    const marker = c + NODE, type = kindOfNode(c).style.item & ~LIST_INSIDE;
    if (mem.readI32(c, N_SPAN) === 1 || type < LIST_NUMBERED || !isMade(marker) || mem.readI32(marker, N_SPAN) === 1) continue;
    const kind = kindOfNode(marker);
    if (kind.node.defaultsName !== ITEM_MARKER) continue;
    const words = marker + NODE, text = ordinalText(here, type), t = mem.readI32(words, N_TEXT);
    if (textContent[t] === text) continue;
    measureText(t, text, kind.style.face, kind.style.white);
    changed.push((words - nodeTable) / NODE);
  }
  return changed;
}
