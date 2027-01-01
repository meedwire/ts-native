// From elements to the node table: one record per box, in document order. A text that is the only content of a box lives in
// the box itself.
import { Map } from "native:map";
import "native:string";
import { mem } from "native:mem";
import {
  SELECTOR_STATE_CHECKED, SELECTOR_STATE_DISABLED, SELECTOR_STATE_ENABLED, SELECTOR_STATE_OPEN, SELECTOR_STATE_OWN_DISABLED, SELECTOR_STATE_TAKES_FOCUS, SELECTOR_STATE_PLACEHOLDER_SHOWN, type SelectorAttribute, type SelectorNode,
} from "@meedwire/ts-native-ui-css";
import {
  NODE_ELEMENT, type UISvgNode, attributeOn, attributeText, controlKind, inlineStyleCss, isComponentNode, isElement, isFragment, isListContent, isSignal, newOwnerScope, nodeFromSignal, releaseOwnerScope,
  runComponent, svgNodeOf, svgText, textOf, type OwnedRun, type OwnerScope, type SignalCell, type UIComponentNode, type UIElement, type UINode, type UIPropChildren,
} from "@meedwire/ts-native-ui";
import { ntuiImageMediaMatches, ntuiImageMimeIsBaseline } from "../image-source.ts";
import { HOLE, filePicture, pictures, svgPicture } from "./pictures";
import { AREA, bareTextStyle, hintTextStyle, lineHintTextStyle, lineTextStyle, partStyle, pictureStyle, CASE_CAPITAL, CASE_LOWER, CASE_NONE, CASE_UPPER, firstStyle, newKind, PAGE, pageRecord, splitStyle, statesIn, type ComputedStyle, type StyleBook, type StyleKind, resetKinds } from "./styles";
import { BACKDROP, INLINE, M_AFTER, M_BEFORE, M_WORDS, inlineClass } from "./cascade";
import { BAR, MARKER, TRIANGLE, barName, hasBar, isHead } from "./gauge";
import { freeFragments } from "./fragments";
import { frames, tables } from "./layout";
import { filtersFull, resetFilters } from "./filters";
import { resetTransforms, transformsFull } from "./looks";
import { resetShapes } from "./shapes";
import { reserveRegion } from "./memory";
import {
  B_BREAK, B_ELEMENT, B_LENDS, B_OUTSIDE, B_SHARED, B_STALE, N_AUTO, N_BITS, N_CONTAINER, N_SPAN, N_STYLE, N_TEXT, N_UP, N_W, NODE, AUTO, S_FLAGS,
  B_TOP, F_ABSOLUTE, F_ATOMIC, F_FIXED, F_INLINE, F_NONE, F_TABLE, N_EXTRA, freeMargins, nodeTable, resetStyles, styleOf, stylesFull,
} from "./tables";
import { freeText, measureText, newText } from "./text";

// The kind of each element, by the number of the node: what restyles it without the element.
export const nodeKinds = reserveRegion(1 << 22);
// The page at work has the nodes from `nodeBase` on: an app with one window has one page, that starts at the first (`seats.ts`).
let nodeBase = 1, nodeTop = 1;
export function seatNodes(base: number, top: number): void { nodeBase = base; nodeTop = top; }
export function ownsNode(node: number): boolean { return node >= nodeBase && node < nodeTop; }
// Where the next node goes, room for more of them at once, and giving back those from `at` on.
export function nodeEnd(): number { return nodeTable + nodeTop * NODE; }
export function newNodes(count: number): number {
  nodeTop += count;
  return nodeTable + (nodeTop - count) * NODE;
}
export function undoNodes(at: number): void {
  mem.fill(at, 0, nodeEnd() - at);
  nodeTop = (at - nodeTable) / NODE;
}

// Whether `n` is a plain inline with a block directly in it.
export function holdsBlock(n: number): boolean {
  if ((mem.readI32(styleOf(n), S_FLAGS) & (F_INLINE | F_ATOMIC)) !== F_INLINE) return false;
  const end = n + mem.readI32(n, N_SPAN) * NODE;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    if ((mem.readI32(styleOf(c), S_FLAGS) & (F_INLINE | F_NONE | F_ABSOLUTE | F_FIXED)) === 0) return true;
  }
  return false;
}

// Gives back the lines or the margins of a node.
export function releaseExtra(n: number): void {
  const extra = mem.readI32(n, N_EXTRA);
  if (extra === 0) return;
  if (mem.readI32(n, N_TEXT) !== 0 || (mem.readI32(styleOf(n), S_FLAGS) & (F_INLINE | F_ATOMIC)) === F_INLINE) freeFragments(n);
  else { if (tables !== undefined && (mem.readI32(styleOf(n), S_FLAGS) & F_TABLE) !== 0) tables.forget(n); freeMargins(extra); }
}
// Gives back what the nodes from `first` to `end` own outside their records.
export function releaseNodes(first: number, end: number): void {
  for (let n = first; n < end; n += NODE) {
    const text = mem.readI32(n, N_TEXT);
    releaseExtra(n);
    if (text !== 0 && (mem.readI32(n, N_BITS) & B_SHARED) === 0) freeText(text);
  }
}
// Empties the tree. With many styles in use they start over too, so the style book has to be a new one.
export function clearTree(): boolean {
  releaseNodes(nodeTable + nodeBase * NODE, nodeEnd());
  undoNodes(nodeTable + nodeBase * NODE);
  if (!looksFull()) return false;
  resetLooks();
  return true;
}
// Whether the page at work starts the styles over when it is composed again: with others alive only when there is no room.
export function startsLooks(): boolean { return letGo === undefined || looksFull(); }
// Styles are not given back one by one: with many in use everything is composed again.
export function looksFull(): boolean { return stylesFull() || transformsFull() || filtersFull(); }
// Pages that share the styles: before they start over, the others let go of theirs.
let letGo: (() => void) | undefined = undefined;
export function shareLooks(others: (() => void) | undefined): void { letGo = others; }
// How many times the styles started over: a style book is of one of them.
let looksTurn = 0;
export function looksTurnOf(): number { return looksTurn; }
export function resetLooks(): void { looksTurn += 1; letGo?.(); resetKinds(); resetStyles(); resetTransforms(); resetFilters(); resetShapes(); }

// Receives each element and where its record is.
export type NodeListener = (element: UIElement, node: number) => void;

// Attribute values that come from signals: when one changes the element is written again.
export function signalsOf(e: UIElement): SignalCell[] {
  const out: SignalCell[] = [], p = e.props;
  for (const value of [p.className, p.id, p.value, p.placeholder, p.disabled, p.checked]) if (isSignal(value)) out.push(value.cell);
  return out;
}
export function classText(e: UIElement): string { return e.className.length > 0 ? e.className : textOf(e.props.className); }
// The width or height of a drawing, when it is a number. In any other unit it is the natural size of the picture.
function plainPixels(text: string): number { const px = Number(text); return px > 0 ? px : 0; }
function pixelText(text: string): number { const px = parseFloat(text); return px > 0 ? px : 0; }
// The `value` of a <data> or of an <li> says something about it, and is not text that it shows.
function shownValue(e: UIElement): string { return e.tagName === "data" || e.tagName === "li" ? "" : fieldValue(e); }
export function fieldValue(e: UIElement): string {
  if (e.props.value !== undefined && e.props.value !== null) return textOf(e.props.value);
  // A field nobody gives a value starts with its `defaultValue`; a textarea, also with what is written inside it.
  if (e.props.defaultValue !== undefined) return textOf(e.props.defaultValue);
  if (e.tagName !== "textarea") return textOf(e.props.value);
  let out = "";
  for (const child of e.children) if (typeof child === "string" || typeof child === "number") out += child;
  return out;
}
// The paragraphs of what a textarea shows, as its nodes have them: an empty one still has the height of a line.
export function shownLines(text: string): string[] {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) if (lines[i] === "") lines[i] = " ";
  return lines;
}
// `cols` and `rows`, or what a browser takes without them.
function countOf(e: UIElement, name: "rows" | "cols", without: number): number {
  const n = parseInt(attributeText(e, name), 10);
  return n > 0 ? n : without;
}
export interface FieldText { text: string; hint: boolean }
// A field without anything to show still has the height of a line.
export function fieldShows(e: UIElement, value: string): FieldText {
  if (value.length > 0) return { text: attributeText(e, "type") === "password" ? hidden(value) : value, hint: false };
  const hint = textOf(e.props.placeholder);
  return { text: hint.length > 0 ? hint : " ", hint: true };
}
function hidden(value: string): string { let out = ""; for (const _ of value) out += "\u2022"; return out; }
function idTextOf(e: UIElement): string { return e.id.length > 0 ? e.id : textOf(e.props.id); }
export function disabledOf(e: UIElement): boolean { return attributeOn(e, "disabled"); }
// Whether the app says if it is checked.
export function isControlled(e: UIElement): boolean { return e.props.checked !== undefined && e.props.checked !== null; }
export function checkedOf(e: UIElement): boolean { return attributeOn(e, isControlled(e) ? "checked" : "defaultChecked"); }

export function openOf(e: UIElement): boolean { return attributeOn(e, "open"); }
function srcsetOf(e: UIElement): string { const text = attributeText(e, "srcSet"); return text.length > 0 ? text : attributeText(e, "srcset"); }
function attributeOf(e: UIElement, name: string): string | undefined {
  let text = "";
  if (name === "id") text = idTextOf(e);
  else if (name === "class") text = classText(e);
  else if (name === "type") text = attributeText(e, "type");
  else if (name === "placeholder") text = textOf(e.props.placeholder);
  else if (name === "value") text = textOf(e.props.value);
  else if (name === "name") text = attributeText(e, "name");
  else if (name === "max") text = attributeText(e, "max");
  else if (name === "min") text = attributeText(e, "min");
  else if (name === "step") text = attributeText(e, "step");
  else if (name === "for") text = attributeText(e, "htmlFor");
  else if (name === "title") text = attributeText(e, "title");
  else if (name === "datetime") text = attributeText(e, "dateTime");
  else if (name === "href") return isLink(e) ? attributeText(e, "href") : undefined;
  else if (name === "disabled") return disabledOf(e) ? "" : undefined;
  else if (name === "readonly") return attributeOn(e, "readOnly") ? "" : undefined;
  else if (name === "checked") return checkedOf(e) ? "" : undefined;
  else if (name === "open" || name === "hidden") return attributeOn(e, name) ? "" : undefined;
  return text.length > 0 ? text : undefined;
}
// An <a> without an address is only a place in the text.
export function isLink(e: UIElement): boolean { return e.tagName === "a" && e.props.href !== undefined && e.props.href !== null; }
// What the sheet of the browser calls an element.
function defaultsOf(e: UIElement, tag: string, control: number, above: SelectorNode): string {
  if (itemName !== undefined) { const own = itemName(e, tag, above); if (own.length > 0) return own; }
  const name = control === 1 ? "input-checkbox" : control === 2 ? "input-radio" : tag === "dialog" && openOf(e) ? (attributeOn(e, "modal") ? "dialog-modal" : "dialog-open") : tag === "a" && isLink(e) ? "a-link" : tag === "abbr" && e.props.title !== undefined ? "abbr-title" : tag === "input" && fieldName !== undefined ? fieldName(e) : tag;
  return attributeOn(e, "hidden") ? "hidden " + name : name;
}
function stateOf(e: UIElement, tag: string): number {
  let bits = e.props.tabIndex === undefined ? 0 : SELECTOR_STATE_TAKES_FOCUS;
  if (tag === "details" || tag === "dialog") return openOf(e) ? bits | SELECTOR_STATE_OPEN : bits;
  if (tag !== "input" && tag !== "button" && tag !== "select" && tag !== "textarea" && tag !== "fieldset" && tag !== "option" && tag !== "optgroup") return bits;
  bits |= disabledOf(e) ? SELECTOR_STATE_DISABLED | SELECTOR_STATE_OWN_DISABLED : SELECTOR_STATE_ENABLED;
  const kind = tag === "input" ? controlKind(e) : 0;
  if (kind === 1 || kind === 2) return checkedOf(e) ? bits | SELECTOR_STATE_CHECKED : bits;
  if (textOf(e.props.placeholder).length > 0 && textOf(e.props.value).length === 0) bits |= SELECTOR_STATE_PLACEHOLDER_SHOWN;
  return bits;
}
// How many elements are among NODES. KNOWN: what a component that is there already gave, that does not run again.
function countIn(nodes: UINode[], known: (node: UIComponentNode) => UINode | undefined): number {
  let n = 0;
  for (let i = 0; i < nodes.length; i++) {
    const child = nodes[i]!;
    if (isElement(child)) n += 1;
    else if (isSignal(child)) n += countIn([nodeFromSignal(child)], known);
    else if (isFragment(child)) n += countIn(child.children, known);
    else if (isComponentNode(child)) {
      const value = known(child) ?? runEarly(child).value;
      earlyAround.push(child);
      n += countIn([value], known);
      earlyAround.pop();
    }
  }
  return n;
}

export function onlySpaces(text: string): boolean {
  for (let i = 0; i < text.byteLength; i++) if (text.byteAt(i) > 32) return false;
  return true;
}
// What stands for the box an element makes where the page asks for an element.
export const madeElement = (tagName: string): UIElement => ({ nodeKind: NODE_ELEMENT, tagName, props: {}, children: [], key: undefined, id: "", className: "" });
const MADE_BEFORE = madeElement("::before"), MADE_AFTER = madeElement("::after"), MADE_BACKDROP = madeElement(BACKDROP);
// The style of the text in one: it takes no room while there is nothing to say.
export function madeTextStyle(book: StyleBook, kind: StyleKind, text: string): number {
  return text.length === 0 || (kind.style.flex && onlySpaces(text)) ? book.hiddenStyle() : bareTextStyle(kind.style);
}
// The letters of an element that a state gives another `text-transform`, in the apps that have one (`letter-case.ts`). NOTE keeps what the app wrote in
// a record, MOVE gives what one record says to another, and RECASED redoes the letters of a node and says whether they are others.
export interface LetterCases {
  note(t: number, written: string): void;
  move(from: number, to: number): void;
  recased(n: number, from: ComputedStyle, to: ComputedStyle): boolean;
}
export let letterCases: LetterCases | undefined;
export function setLetterCases(by: LetterCases): void { letterCases = by; }
// Puts a text that the app wrote in a record, as `text-transform` shows it.
export function sayText(t: number, text: string, style: ComputedStyle): void {
  if (style.letterCase === CASE_NONE) { measureText(t, text, style.face, style.white); return; }
  if (letterCases !== undefined) letterCases.note(t, text);
  measureText(t, cased(text, style.letterCase), style.face, style.white);
}
export function cased(text: string, how: number): string {
  if (how === CASE_NONE) return text;
  if (how === CASE_UPPER) return text.toUpperCase();
  if (how === CASE_LOWER) return text.toLowerCase();
  if (how !== CASE_CAPITAL) return text;
  let out = "", start = true;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    out += start ? c.toUpperCase() : c;
    start = c === " " || c === "\n" || c === "-";
  }
  return out;
}

// A component that is run before its place is reached, to count its elements. The run is used once.
export interface EarlyRun { run: OwnedRun<UINode>; scope: OwnerScope }
const earlyRuns = new Map<UIComponentNode, EarlyRun>();
// The components around what runs early that have no place yet, from the outside in.
export const earlyAround: UIComponentNode[] = [];
function runEarly(node: UIComponentNode): OwnedRun<UINode> {
  const known = earlyRuns.get(node);
  if (known !== undefined) return known.run;
  const scope = newOwnerScope(), run = runComponent(node, scope);
  earlyRuns.set(node, { run, scope });
  return run;
}
export function takeEarlyRun(node: UIComponentNode): EarlyRun | undefined {
  if (earlyRuns.size === 0) return undefined;
  const known = earlyRuns.get(node);
  earlyRuns.delete(node);
  return known;
}

// Those of components that were known already, or that are inside one that was.
export function dropEarlyRuns(): void {
  for (const early of earlyRuns.values()) releaseOwnerScope(early.scope);
  earlyRuns.clear();
  earlyAround.length = 0;
}

// Writes the nodes of a signal or of a component; without one, their value now is written like anything else.
export type SlotMaker = (source: UINode, parent: number, kind: StyleKind, above: SelectorNode | undefined) => boolean;

// How many nodes were written since the start, for the tests of cost.
export let nodesWritten = 0;
// What a <select>, its options and a <datalist> are made of, in the apps that have one (`select.ts`). -1 when what is in the element is composed
// as in any other; 1 when what was composed is out of the flow, 0 when not.
export type Chooser = (composer: Composer, e: UIElement, at: number, kind: StyleKind, above: SelectorNode | undefined) => number;
let chooser: Chooser | undefined;
export function setChooser(by: Chooser): void { chooser = by; }
// The names and the marker of list items, in the apps that have a list (`ordinals.ts`). NAMED says "" for what is not of a list; MARKER says -1
// for what gets no marker, and whether it is out of the flow.
export type ItemNames = (e: UIElement, tag: string, above: SelectorNode) => string;
export type ItemMarker = (composer: Composer, e: UIElement, at: number, kind: StyleKind) => number;
let itemName: ItemNames | undefined, itemMarker: ItemMarker | undefined;
// The browser's own name for an <input> that is not a text field, as a date is (`dates.ts`).
let fieldName: ((e: UIElement) => string) | undefined;
export function setFieldName(named: (e: UIElement) => string): void { fieldName = named; }
export function setListItems(named: ItemNames, marker: ItemMarker): void { itemName = named; itemMarker = marker; }

const NO_SOURCES: UIElement[] = [];
export class Composer {
  slots: SlotMaker | undefined = undefined;
  // The same for the rows of a list.
  rows: SlotMaker | undefined = undefined;
  book: StyleBook;
  listener: NodeListener;
  // No rules about attributes or places: what a selector reads is the element and its parents.
  plain: boolean;
  // What may change the numbers of the lists happened (`ordinals.ts`).
  marked = false;
  // A style gave a marker to an <li> that was made without its box: from then on each one gets it.
  everyMarker = false;
  // Device pixels per px: which file of a set is shown.
  density = 1;
  // The choices of the <picture> being composed, and what the last element with a picture got: its number, and the text in its place.
  sources: UIElement[] = NO_SOURCES;
  picture = 0;
  alt = "";
  constructor(book: StyleBook, listener: NodeListener) {
    this.book = book;
    this.plain = book.sheet.placed.length === 0 && book.sheet.source.attributeNames.length === 0;
    this.listener = listener;
  }

  newNode(style: number, parent: number, bits: number): number {
    const at = nodeTable + nodeTop * NODE;
    nodeTop += 1;
    nodesWritten += 1;
    mem.writeI32(at, N_STYLE, style);
    mem.writeI32(at, N_UP, parent === 0 ? 0 : (at - parent) / NODE);
    mem.writeI32(at, N_W, AUTO);
    mem.writeI32(at, N_AUTO, AUTO);
    mem.writeI32(at, N_CONTAINER, AUTO);
    mem.writeI32(at, N_BITS, bits | B_STALE);
    return at;
  }
  finish(at: number, outside: boolean): void {
    mem.writeI32(at, N_SPAN, (nodeTable + nodeTop * NODE - at) / NODE);
    if (outside) mem.writeI32(at, N_BITS, mem.readI32(at, N_BITS) | B_OUTSIDE);
    if (holdsBlock(at)) mem.writeI32(at, N_STYLE, splitStyle(mem.readI32(at, N_STYLE)));
  }
  writeContent(at: number, text: string, style: ComputedStyle): void {
    const t = newText();
    mem.writeI32(at, N_TEXT, t);
    sayText(t, text, style);
  }

  // The page: the <body>, a block of the width of the viewport around the root of the app. <html> gives it what is inherited and has no box.
  pageKind(): StyleKind {
    this.top ??= this.book.page;
    if (this.top === undefined) {
      const html: SelectorNode = { tagName: "html", id: "", className: "", defaultsName: "div" }, around = this.book.styleFor(firstStyle(), html);
      this.book.view = { ...this.book.view, rootFontSize: around.fontSize };
      const body: SelectorNode = { tagName: "body", id: "", className: "", defaultsName: "div", parent: html, childCount: 1, empty: false }, own = this.book.styleFor(around, body);
      this.book.canvas = pageRecord(around.id, own.id);
      this.top = this.book.page = newKind(body, own, PAGE, 0);
    }
    return this.top;
  }
  page(root: UINode, write?: (parent: number, kind: StyleKind) => boolean): number {
    const top = this.pageKind(), at = this.newNode(top.style.id, 0, B_ELEMENT);
    this.last = undefined;
    mem.writeI32(nodeKinds, (at - nodeTable) / NODE * 4, top.at);
    this.finish(at, write === undefined ? this.child(root, at, top, top.node) : write(at, top));
    return at;
  }
  top: StyleKind | undefined = undefined;

  // What is in an element with this tag, or in a fragment (""), and how many elements an element has: `instances.ts` also needs what they were given.
  all(nodes: UINode[], _given: UIPropChildren, _tag: string, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean {
    let outside = false;
    for (let i = 0; i < nodes.length; i++) if (this.child(nodes[i]!, parent, kind, above)) outside = true;
    return outside;
  }
  // KNOWN says what one that is there already gave.
  elementsIn(e: UIElement): number { this.counted.length = 0; return countIn(e.children, this.known); }
  known: (node: UIComponentNode) => UINode | undefined = () => undefined;
  // Those it said in this count: two that are alike are two of them.
  counted: number[] = [];
  // The element before, for sheets with rules about places.
  last: SelectorNode | undefined = undefined;
  // Each returns whether something inside is out of the flow. `above` is the parent for selectors.
  child(node: UINode, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean {
    if (isElement(node)) return this.slots !== undefined && signalsOf(node).length > 0 ? this.slots(node, parent, kind, above) : this.element(node, parent, kind, above);
    if (isSignal(node)) return this.slots !== undefined ? this.slots(node, parent, kind, above) : this.child(nodeFromSignal(node), parent, kind, above);
    if (isComponentNode(node)) {
      if (this.slots !== undefined) return this.slots(node, parent, kind, above);
      const early = takeEarlyRun(node);
      return this.child((early === undefined ? runComponent(node, newOwnerScope()) : early.run).value, parent, kind, above);
    }
    if (isFragment(node)) return this.all(node.children, node.given, "", parent, kind, above);
    this.text("" + node, parent, kind.style);
    return false;
  }
  text(text: string, parent: number, style: ComputedStyle): void {
    if (text.length === 0 || (style.flex && onlySpaces(text))) return;
    const at = this.newNode(bareTextStyle(style), parent, 0);
    this.writeContent(at, text, style);
    this.finish(at, false);
  }
  // What selectors read, whole: only for sheets that look at places or attributes.
  selectorNode(e: UIElement, above: SelectorNode | undefined, stateBits: number, defaultsName: string): SelectorNode {
    const attributes: SelectorAttribute[] = [], before = this.last;
    for (const name of this.book.sheet.source.attributeNames) {
      const value = attributeOf(e, name);
      if (value !== undefined) attributes.push({ name, value });
    }
    return {
      tagName: e.tagName, id: idTextOf(e), className: this.className(e), defaultsName, attributes, stateBits, parent: above, previousSibling: before,
      siblingIndex: before === undefined ? 0 : (before.siblingIndex ?? 0) + 1,
      childCount: !this.book.sheet.counts ? undefined : isListContent(e) ? e.rowKeys.length : this.elementsIn(e), empty: (isListContent(e) ? e.rowKeys.length === 0 : e.children.length === 0) && shownValue(e).length === 0,
    };
  }
  // The same for an element of a block.
  markupNode(tag: string, id: string, className: string, above: SelectorNode | undefined, childCount: number, empty: boolean): SelectorNode {
    const attributes: SelectorAttribute[] = [], before = this.last;
    for (const name of this.book.sheet.source.attributeNames) {
      const value = name === "id" ? id : name === "class" ? className : "";
      if (value.length > 0) attributes.push({ name, value });
    }
    return {
      tagName: tag, id, className, defaultsName: tag, attributes, stateBits: 0, parent: above, previousSibling: before,
      siblingIndex: before === undefined ? 0 : (before.siblingIndex ?? 0) + 1, childCount, empty,
    };
  }
  // The class of an element, with one more for its inline style.
  className(e: UIElement): string {
    const style = e.props.style, text = classText(e);
    if (style === undefined || style === null) return text;
    const css = inlineStyleCss(style, "." + INLINE);
    if (css.length === 0) return text;
    const name = inlineClass(this.book.sheet, css);
    return text.length === 0 ? name : text + " " + name;
  }
  // The style for the picture of an element, or its own when it has none.
  pictureOf(e: UIElement, own: ComputedStyle): number {
    this.picture = 0;
    this.alt = "";
    if (e.tagName === "svg") {
      const drawing = svgNodeOf(e), picture = svgPicture(svgText(drawing), drawing), known = pictures[picture]!;
      return pictureStyle(own, picture, known.width, known.height, plainPixels(attributeText(e, "width")), plainPixels(attributeText(e, "height")));
    }
    const picture = this.sourceOf(e), known = pictures[picture]!, wide = pixelText(attributeText(e, "width")), tall = pixelText(attributeText(e, "height"));
    this.picture = picture;
    if (known.state < 0) {
      this.alt = attributeText(e, "alt");
      if (this.alt.length > 0) return wide > 0 || tall > 0 ? pictureStyle(own, 0, 0, 0, wide, tall) : own.id;
    }
    return pictureStyle(own, picture, known.width, known.height, wide, tall);
  }
  // The first choice around it that is for this screen, or its own.
  sourceOf(e: UIElement): number {
    for (const source of this.sources) {
      const media = attributeText(source, "media"), type = attributeText(source, "type");
      if ((media.length > 0 && !ntuiImageMediaMatches(media, this.book.view.width)) || (type.length > 0 && !ntuiImageMimeIsBaseline(type))) continue;
      const picture = filePicture("", srcsetOf(source), this.density);
      if (picture > 0) return picture;
    }
    return filePicture(attributeText(e, "src"), srcsetOf(e), this.density);
  }
  sourcesIn(e: UIElement, count: number): UIElement[] {
    const out: UIElement[] = [];
    for (let i = 0; i < count; i++) { const child = e.children[i]!; if (isElement(child) && child.tagName === "source") out.push(child); }
    return out;
  }
  // What a field shows: its value, or its hint while there is none.
  fieldText(e: UIElement, at: number, own: ComputedStyle): void {
    const shown = fieldShows(e, fieldValue(e)), node = this.newNode(shown.hint ? hintTextStyle(own) : bareTextStyle(own), at, 0);
    this.writeContent(node, shown.text, own);
    this.finish(node, false);
  }
  areaText(e: UIElement, at: number, own: ComputedStyle): void {
    const shown = fieldShows(e, fieldValue(e)), style = shown.hint ? lineHintTextStyle(own) : lineTextStyle(own);
    for (const line of shownLines(shown.text)) {
      const node = this.newNode(style, at, 0);
      this.writeContent(node, line, own);
      this.finish(node, false);
    }
  }
  // The box that an element makes before or after what it has. Its text is a node of its own, there when a rule can give it one.
  make(kind: StyleKind, which: number, parent: number, words: boolean): boolean {
    const own = this.book.madeKind(kind, which), { style } = own, at = this.newNode(style.id, parent, B_ELEMENT);
    mem.writeI32(nodeKinds, (at - nodeTable) / NODE * 4, own.at);
    this.listener(which === M_BEFORE ? MADE_BEFORE : MADE_AFTER, at);
    if (words) {
      const text = this.book.madeText(own), node = this.newNode(madeTextStyle(this.book, own, text), at, 0);
      this.writeContent(node, text, style);
      this.finish(node, false);
    }
    this.finish(at, false);
    return style.outside;
  }
  bar(kind: StyleKind, name: string, parent: number, drawn?: UISvgNode): void {
    const own = this.book.kindFor(kind, BAR, name, "", "", 0), shape = name === MARKER ? TRIANGLE : drawn;
    const at = this.newNode(shape !== undefined ? pictureStyle(own.style, svgPicture(name, shape), 0, 0, 0, 0) : own.style.id, parent, B_ELEMENT);
    mem.writeI32(nodeKinds, (at - nodeTable) / NODE * 4, own.at);
    this.finish(at, false);
  }
  // What is behind a modal is the first thing in it, and `paint.ts` puts it under the modal.
  backdrop(kind: StyleKind, parent: number): void {
    const own = this.book.kindFor(kind, BACKDROP, BACKDROP, "", "", 0), at = this.newNode(own.style.id, parent, B_ELEMENT | B_TOP);
    mem.writeI32(nodeKinds, (at - nodeTable) / NODE * 4, own.at);
    this.listener(MADE_BACKDROP, at);
    this.finish(at, false);
  }
  element(e: UIElement, parent: number, inside: StyleKind, above: SelectorNode | undefined): boolean {
    const tag = e.tagName, control = tag === "input" ? controlKind(e) : 0, count = e.children.length;
    const defaults = defaultsOf(e, tag, control, inside.node), state = statesIn(stateOf(e, tag), inside.node);
    const node = this.plain ? undefined : this.selectorNode(e, above, state, defaults);
    const kind = node === undefined ? this.book.kindFor(inside, tag, defaults, idTextOf(e), this.className(e), state) : this.book.kindOf(inside, node);
    const own = kind.style, at = this.newNode(tag === "svg" || tag === "img" ? this.pictureOf(e, own) : tag === "native" ? pictureStyle(own, HOLE, 0, 0, 0, 0) : tag === "textarea" ? pictureStyle(own, AREA, 0, 0, countOf(e, "cols", 20), countOf(e, "rows", 2)) : partStyle(e, own), parent, tag === "br" || tag === "wbr" ? B_ELEMENT | B_BREAK : B_ELEMENT);
    const out = own.outside, only = count === 1 ? e.children[0]! : undefined;
    // A <q> makes its quotes without a rule of the page.
    const none = tag !== "q" && (this.book.sheet.makes.length === 0 || (control === 0 && " input img svg br wbr native textarea select iframe progress meter ".includes(` ${tag} `)));
    const makes = none ? 0 : this.book.makesFor(kind), words = (makes & M_WORDS) !== 0;
    mem.writeI32(nodeKinds, (at - nodeTable) / NODE * 4, kind.at);
    const top = tag === "dialog" && openOf(e) && attributeOn(e, "modal");
    if (top) mem.writeI32(at, N_BITS, mem.readI32(at, N_BITS) | B_TOP);
    this.listener(e, at);
    if (top) this.backdrop(kind, at);
    // The <legend> that starts a <fieldset> is on its top border (`legend.ts`).
    if (frames !== undefined && tag === "legend" && at === parent + NODE && inside.node.tagName === "fieldset") mem.writeI32(at, N_BITS, mem.readI32(at, N_BITS) | B_LENDS);
    // A <summary> has the triangle that says whether what comes after it is there.
    const heads = isHead(kind.node);
    if (heads) this.bar(kind, MARKER, at);
    // A list item has a box for its marker when its style shows one.
    const item = itemMarker === undefined ? -1 : itemMarker(this, e, at, kind), marked = item >= 0;
    let outside = item > 0;
    if ((makes & M_BEFORE) !== 0 && this.make(kind, M_BEFORE, at, words) || top) outside = true;
    const chosen = chooser === undefined ? -1 : chooser(this, e, at, kind, node);
    if (chosen >= 0) { if (chosen > 0) outside = true; }
    else if (tag === "input" && control === 0) this.fieldText(e, at, own);
    else if (tag === "textarea") this.areaText(e, at, own);
    else if (hasBar(tag)) this.bar(kind, barName(e), at);
    else if (count === 0 && !(this.rows !== undefined && isListContent(e))) {
      const text = control === 1 || control === 2 ? "" : tag === "img" ? this.alt : shownValue(e);
      // A <br> has no text. A <wbr> has an empty one: that tells the layout that the line only may end there.
      if (tag === "wbr") this.writeContent(at, "", own);
      else if (text.length > 0) {
        if (own.flex || out || makes !== 0 || heads || marked) this.text(text, at, own); else this.writeContent(at, text, own);
      }
    } else if (typeof only === "string" && only.length > 0 && !own.flex && !out && makes === 0 && tag !== "details" && !heads && !marked) {
      this.writeContent(at, only, own);
    } else if (this.rows !== undefined && isListContent(e)) {
      if (this.rows(e, at, kind, node)) outside = true;
    } else {
      const sources = this.sources;
      if (tag === "picture") this.sources = this.sourcesIn(e, count);
      this.last = undefined;
      if (this.all(e.children, e.props.children, tag, at, kind, node)) outside = true;
      this.sources = sources;
    }
    if ((makes & M_AFTER) !== 0 && this.make(kind, M_AFTER, at, words)) outside = true;
    this.finish(at, outside);
    this.last = node;
    return outside || out;
  }
}
