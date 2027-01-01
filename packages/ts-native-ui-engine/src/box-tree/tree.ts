// The screen that lives: a page whose signals and components have a place in the node table. When something they read changes,
// only their nodes are written again, and only the boxes that see a difference are laid out again.
import { Map } from "native:map";
import { mem } from "native:mem";
import { SELECTOR_STATE_INTERACTION_MASK, SELECTOR_STATE_CHECKED, SELECTOR_STATE_OPEN, SELECTOR_STATE_PLACEHOLDER_SHOWN, type SelectorNode } from "@meedwire/ts-native-ui-css";
import {
  attributeOn, attributeText, isComponentNode, isElement, isListContent, isSignal, newOwnerScope, nodeFromSignal, ownsSomething, releaseOwnerScope, runComponent, sameComponent, takeChangedWatchers,
  unwatchSignals, watchSignals, type OwnerScope, type UIComponentNode, type UIElement, type UINode, type OwnedRun, type SignalCell,
} from "@meedwire/ts-native-ui";
import { cased, classText, dropEarlyRuns, earlyAround, fieldShows, shownLines, signalsOf, Composer, holdsBlock, isLink, newNodes, openOf, nodeEnd, ownsNode, startsLooks, nodeKinds, onlySpaces, releaseExtra, releaseNodes, resetLooks, sayText, takeEarlyRun, undoNodes, type NodeListener } from "./compose";
import { forgetLastFragment, scratchMark, scratchReset, scratchTake } from "./fragments";
import { forgetList, layoutTree } from "./out-of-flow";
import { clearScrolls, largerBy, setPageScroll, setScroll } from "./paint";
import { anchorAt, anchored, forgetHeights, measured, newSpacers, openRows, rowsFor, writeSpacers, type ListRows } from "./lists";
import { forgetRooms, pageRoom, snapPoint, snaps, withinRoom } from "./scroll";
import { backgrounds } from "./backgrounds";
import { carryNative, newNative, type NativeHeld } from "./natives";
import { boxTakes, nextShown, pictureLost, pictureTakes, pictureWanted, pictures, picturesSettled } from "./pictures";
import { unmarked, forgetInk, kindOfNode, restyle, restyleText, sameLayout, samePicture, staleUpTo, unplace } from "./restyle";
import { matchedRules, placeBits, sameAround, type CascadeRule } from "./cascade";
import { isMade, leaveClassOf, mayStay, sameElement, twinOf, type Leaver } from "./leaving";
import { freeLooks, keepLooksIn, newLooks, TRANSFORM, transformTable } from "./looks";
import { NTUI_WEB_MOTION_PHASE_AFTER, NTUI_WEB_MOTION_PHASE_BEFORE, ntuiWebMotionSample, ntuiWebMotionSampleOut } from "../motion-timing";
import { E_ANIMATION, E_ANIMATION_END, E_ITERATION, changesFor, changesInside, changesText, showChanges, writeChanges, type Changes, type Words } from "./transitions";
import { anySnaps, bareTextStyle, hintTextStyle, lineHintTextStyle, lineTextStyle, firstStyle, kindList, pictureKnown, pictureStylesAgain, splitStyle, withStates, type ComputedStyle, type StyleBook, type StyleKind } from "./styles";
import {
  AUTO, B_ELEMENT, B_ESCAPES, B_FORCED, B_LEARNED, B_LEAVING, B_MOVED, B_OUTSIDE, B_PERCENT, B_SIZES, B_STALE, B_THROUGH, B_TOP, B_USED, F_ABSOLUTE, F_ATOMIC, F_COLUMN, F_FIXED, F_FLEX, F_GRID, F_TABLE, F_INLINE, F_NONE, F_PAN_X, F_PAN_Y, N_AUTO, N_BASE, N_BITS, N_CONTAINER, N_EXTRA, N_H, N_LAST, N_MAX, N_MIN, N_SPAN, N_STYLE, N_TEXT, N_UP, N_W, N_X, N_Y, NODE, PX,
  L_MOVED, L_PICTURE, S_TRANSFORM, freeStyle, newStyle, S_BB, S_BT, S_FLAGS, S_GRADIENT, S_IT, S_OPACITY, S_PAINT, S_PICTURE, S_ROW_GAP, STYLE, nodeTable, resolveFixed, styleOf, styleTable, keptScroll,
} from "./tables";
import { textContent } from "./text";
import { layoutChange } from "./update";

// A modal <dialog>: its place, what had the focus when it opened, and whether it is open for the app and not only for the page.
export interface Top { place: Place; had: Place | undefined; open: boolean }
// A place is a range of nodes that comes from a signal or from a component, or an element that something has to find again. Places are
// kept in document order, a range before what is inside it.
export const P_SIGNAL = 0, P_COMPONENT = 1, P_ELEMENT = 2, P_PAGE = 3, P_LIST = 4;
export interface Place {
  id: number;
  kind: number;
  // The number of its first node, and how many a range has.
  node: number;
  count: number;
  // How far its nodes went, while what is around it is being replaced: `node` is where they were until that ends.
  shift: number;
  outer: Place | undefined;
  inside: StyleKind;
  above: SelectorNode | undefined;
  before: SelectorNode | undefined;
  source: UINode;
  element: UIElement | undefined;
  cells: SignalCell[];
  scope: OwnerScope | undefined;
  // The choices of the <picture> around it, and of an image: the number of its picture and whether the app was told of it.
  sources: UIElement[];
  picture: number;
  heard: boolean;
  // It is one text.
  text: boolean;
  // For sheets with rules about places: what it gave, and the elements directly in it as selectors see them.
  content: UINode;
  siblings: string;
  // The last element in it, or before it if it has none.
  after: SelectorNode | undefined;
  again: boolean;
  changed: boolean;
  kept: boolean;
  gone: boolean;
  // Of a component of the system: what it has of it.
  native: NativeHeld | undefined;
  // How far its contents are scrolled, in units.
  x: number;
  y: number;
  // How much its scroll bars show, 0 to 255.
  bars: number;
  rows: ListRows | undefined;
  motion: Motion | undefined;
  // What of it is on its way from the style it had, and the number of the record it showed before the last change.
  changes: Changes | undefined;
  shown: number;
  // Whether the person checked it or not, or opened it, when that is not what the element says.
  checked: boolean | undefined;
  // Somebody holds on to it: it is told where it goes on.
  held: boolean;
  // Of a field a person was in: the name of its text, and the value the element gave last.
  field: string;
  seed: string;
  // Of one that wants to know: where it is in its parent and its size, as it was told, in units.
  box: number[] | undefined;
}
// An animation: a style of its own that is written again at each instant. BORN: when it started, in ms; -1 = at the next instant.
// WAITS: what is shown is what it has before it begins.
export interface Motion { style: ComputedStyle; kind: StyleKind; parent: ComputedStyle; matched: CascadeRule[]; looks: number; born: number; done: boolean; turn: number; waits: boolean }
// Something an animation or a transition says: the code of its handler, the name and the time in seconds.
export interface MotionEvent { place: Place; code: number; name: string; seconds: number }
export function addressOf(node: number): number { return nodeTable + node * NODE; }
function isList(tag: string): boolean { return tag === "ul" || tag === "ol" || tag === "menu"; }
function numberOfNode(at: number): number { return (at - nodeTable) / NODE; }
// The number of the node around the one of a place.
function upOf(place: Place): number { return place.node - mem.readI32(addressOf(place.node), N_UP); }
// The element of LIST that PLACES[I] is directly in, -1 = none of them.
function aroundOf(places: Place[], i: number): number {
  const up = upOf(places[i]!);
  for (let k = i - 1; k >= 0; k--) if (places[k]!.node === up && places[k]!.kind === P_ELEMENT) return k;
  return -1;
}
const ANYWHERE = -1, TOP = -2;
// The elements of PLACES with the tag and the key of E that are directly in the node UP, or in none of them (TOP), or ANYWHERE. One that was kept
// goes on in itself.
function alikeIn(places: Place[], e: UIElement, up: number): number[] {
  const out: number[] = [];
  let end = 0;
  for (let k = 0; k < places.length; k++) {
    const p = places[k]!, other = p.element;
    if (p.kept || other === undefined) continue;
    if (up === TOP) {
      if (p.node < end) continue;
      end = p.node + mem.readI32(addressOf(p.node), N_SPAN);
    }
    if (other.tagName === e.tagName && other.key === e.key && (up < 0 || upOf(p) === up)) out.push(k);
  }
  return out;
}
// The same one among those of its class. When its class changed, the one at the same place among those of its tag: if there are as many, or,
// among the children of one parent, if that one is new there.
function twinAmong(i: number, from: Place[], to: Place[], up: number, now: number): number {
  const e = from[i]!.element!, name = classText(e), had = alikeIn(from, e, up), have = alikeIn(to, e, now), at = had.indexOf(i);
  // Of one with no place directly around it, not all are at the top: a component that was written again is in an element, further out.
  if (at < 0) return -1;
  let turn = 0;
  for (let k = 0; k < at; k++) if (classText(from[had[k]!]!.element!) === name) turn += 1;
  for (const k of have) if (classText(to[k]!.element!) === name) { if (turn === 0) return k; turn -= 1; }
  const other = at < have.length ? to[have[at]!]!.element! : undefined;
  if (other === undefined || other.id.length > 0) return -1;
  if (had.length === have.length) return have[at]!;
  const taken = classText(other);
  return up !== ANYWHERE && !had.some((k) => classText(from[k]!.element!) === taken) ? have[at]! : -1;
}

// More changes than this in a frame are laid out in one pass over the page.
const FEW = 4;

// For tests: every element has a place, not only those that something can happen to.
let everyElement = false;
export function placeEveryElement(on: boolean): void { everyElement = on; }
// The places of every page by their number, which is what a signal that changes says. The number of a place that left is only given again
// after what was said was heard: until then it may be about the place that left.
const byId: (Place | undefined)[] = [], freeIds: number[] = [], leftIds: number[] = [];
export function forgetId(id: number): void {
  byId[id] = undefined;
  leftIds.push(id);
}
// The tree being written, for a component that has to know where it is.
let working: Tree | undefined = undefined;
// The closest one of COMPONENT around what is running now.
export function componentAround(component: (props: never) => UINode): UIComponentNode | undefined {
  for (let i = earlyAround.length - 1; i >= 0; i--) if (earlyAround[i]!.component === component) return earlyAround[i];
  for (let o = working?.outer; o !== undefined; o = o.outer) { const own = componentOf(o.source); if (own !== undefined && own.component === component) return own; }
  return undefined;
}
/** Whether a component is running. */
export function isComposing(): boolean { return working?.outer !== undefined; }
// The elements that have a place of their own whatever they listen to. It is asked of each element of the page: a search in one text of
// names got slower with each name.
function hasPlace(tag: string): boolean {
  switch (tag) {
    case "button": case "input": case "textarea": case "label": case "details": case "summary": case "dialog":
    case "select": case "option": case "datalist": case "ul": case "ol": case "menu": return true;
    default: return false;
  }
}
// Who keeps what each <select> and date field shows: told of each one, and of each <input>, that gets a place, and of what is written again.
export interface Choices { met(place: Place): void; rewritten(at: number, nodes: number): void }
// The numbers of the lists, in the apps that have one (`ordinals.ts`, `useLists`). NUMBER writes those that changed and adds their nodes to
// TOUCHED; WANTED gives a marker to the <li> that have none yet, those written at FROM being at START now.
export type Numbering = (tree: Tree, touched: number[]) => void;
export type Markers = (tree: Tree, from: number, start: number) => void;
let numbering: Numbering | undefined, markersWanted: Markers | undefined;
export function setNumbering(number: Numbering, wanted: Markers): void { numbering = number; markersWanted = wanted; }
// Whether a transform of a node, or of what is around it, makes it larger.
function enlarged(n: number, root: number): boolean {
  let larger = false;
  for (let at = n; !larger; at -= mem.readI32(at, N_UP) * NODE) {
    const s = styleOf(at);
    larger = (mem.readI32(s, S_PAINT) & L_MOVED) !== 0 && largerBy(transformTable + mem.readI32(s, S_TRANSFORM) * TRANSFORM) > 1.001;
    if (at === root) break;
  }
  return larger;
}
export class Tree {
  book: StyleBook;
  composer: Composer;
  // px.
  width: number;
  height: number;
  root = 0;
  places: Place[] = [];
  // How many times the page was laid out.
  laid = 0;
  // The places of what is being written, and those of what it replaces.
  fresh: Place[] = [];
  pool: Place[] = nothing;
  // The pool that the three chains are about: its components by themselves, by what they are given and the kind of parent, and by what they are given.
  sorted: Place[] = nothing;
  poolMarked = false;
  own = new Chains<UIComponentNode>();
  alikeHere = new Chains<number>();
  alike = new Chains<number>();
  numbers = new Numbers();
  outer: Place | undefined = undefined;
  // The components that were kept in another kind of parent, until they get the styles of it.
  rekind: Place[] = [];
  spare: OwnerScope = newOwnerScope();
  // Nodes whose contents changed since the last layout.
  touched: number[] = [];
  moved = false;
  // The lists of the page, and what is scrolled.
  lists: Place[] = [];
  scrolled: Place[] = [];
  // Those that want to know where they are and how large.
  sized: Place[] = [];
  // Some element had an `onPointer*`: from then on each pointer is followed.
  hears = false;
  // Those with an animation.
  moving: Place[] = [];
  // Those with something on its way from one style to another.
  changing: Place[] = [];
  // Elements the app no longer has, whose last animation runs. Nothing finds them: their places have no element.
  leaving: Place[] = [];
  events: MotionEvent[] = [];
  // Those that are a component of the system, and the components that lost their element.
  natives: Place[] = [];
  // The modals, the first one that opened under the others, with those on their way out (`modals.ts`).
  tops: Top[] = [];
  // Told of the <select> elements (`select.ts`).
  choices: Choices | undefined = undefined;
  // The lists, whose items `ordinals.ts` numbers.
  numbered: Place[] = [];
  lostNatives: NativeHeld[] = [];
  now = 0;
  // The last field that asks for the focus when it appears.
  eager: Place | undefined = undefined;
  // Rows of lists that a frame may bring ahead of what is in view, and whether there are more to bring.
  ahead = 1;
  // The place a person is moving, which comes to rest by itself; the others do it after each layout.
  grabbed: Place | undefined = undefined;
  unsnapped = false;
  waiting = false;

  constructor(book: StyleBook, width: number, height: number) {
    this.book = book;
    this.width = width;
    this.height = height;
    this.composer = this.newComposer(book, (element: UIElement, node: number): void => {
      if (this.wanted(element) || this.happens(node)) {
        const place = this.addPlace(P_ELEMENT, node, element, kindOfNode(node), undefined);
        if (element.tagName === "img") { place.picture = this.composer.picture; this.settled = -1; }
        if (element.tagName === "dialog" && (mem.readI32(node, N_BITS) & B_TOP) !== 0) { place.held = true; this.tops.push({ place, had: undefined, open: false }); }
        if (this.choices !== undefined && (element.tagName === "select" || element.tagName === "input")) this.choices.met(place);
        if (numbering !== undefined && isList(element.tagName)) this.numbered.push(place);
        if (element.props.mount !== undefined) { place.native = newNative(element.props.mount); this.natives.push(place); }
      }
    });
    this.composer.slots = (source: UINode, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean => this.slot(source, parent, kind, above);
    this.composer.rows = (source: UINode, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean => this.list(source, parent, kind, above);
    this.composer.known = (component: UIComponentNode): UINode | undefined => { 
      const at = this.find(component, undefined);
      if (at < 0) return undefined;
      this.composer.counted.push(at);
      return this.pool[at]!.content;
    };
  }

  // What a page that keeps something with each component does in another way (`instances.ts`). There SAME says that the last run of a body gave what
  // the one before gave, and it hears when the page is laid out and shown.
  same = false;
  newComposer(book: StyleBook, listener: NodeListener): Composer { return new Composer(book, listener); }
  runAgain(_place: Place, component: UIComponentNode, scope: OwnerScope): OwnedRun<UINode> { return runComponent(component, scope); }
  poolOf(old: Place[]): Place[] { return old.filter((place) => place.rows !== undefined); }
  written(): void { dropEarlyRuns(); }
  waitsLaidOut(): boolean { return false; }
  tellLaidOut(): void {}
  waitsShown(): boolean { return false; }
  tellShown(): void {}
  mount(app: UINode): number {
    this.root = this.write(app);
    layoutTree(this.root, this.width * PX, this.height * PX);
    this.layout();
    return this.root;
  }
  write(app: UINode): number {
    working = this;
    const root = this.composer.page(app, (parent: number, kind: StyleKind): boolean => this.fill(this.addPlace(P_PAGE, nodeEnd(), app, kind, kind.node), app, parent));
    this.places = this.fresh;
    this.fresh = [];
    this.written();
    this.moved = true;
    return root;
  }
  // Gives back everything the page has. The nodes have to be the last ones of the table.
  unmount(): void {
    for (const place of this.places) this.drop(place);
    this.places = [];
    this.leaving = [];
    if (!this.loose) this.letGo();
    forgetList(this.root, nodeEnd());
    undoNodes(this.root);
  }

  // Whether an element has to be found again.
  wanted(e: UIElement): boolean {
    if (hearsPointer(e.props)) { this.hears = true; return true; }
    if (everyElement) return true;
    if (e.tagName === "img") return e.props.onLoad !== undefined || e.props.onError !== undefined || (attributeText(e, "alt").length > 0 && this.composer.picture > 0 && pictures[this.composer.picture]!.state === 0);
    const p = e.props;
    if (p.mount !== undefined) return true;
    if (this.book.sheet.turns && hearsMotion(e)) return true;
    return p.leaveClassName !== undefined || p.onClick !== undefined || p.onPress !== undefined || p.onScroll !== undefined || p.onLayout !== undefined || p.onSubmit !== undefined || p.tabIndex !== undefined || hasPlace(e.tagName) || (e.tagName === "li" && e.props.value !== undefined) || isLink(e);
  }
  // The place of an element, by the number of its node.
  placeOf(node: number): Place | undefined {
    const places = this.places;
    let low = 0, high = places.length;
    while (low < high) { const middle = (low + high) >> 1; if (places[middle]!.node <= node) low = middle + 1; else high = middle; }
    for (let i = low - 1; i >= 0 && places[i]!.node === node; i--) if (places[i]!.kind === P_ELEMENT) return places[i];
    return undefined;
  }
  addPlace(kind: number, node: number, source: UINode, inside: StyleKind, above: SelectorNode | undefined): Place {
    const id = freeIds.pop() ?? byId.length;
    const place: Place = {
      id, kind, node: numberOfNode(node), count: 0, shift: 0, outer: this.outer, inside, above, before: this.composer.last, source, element: isElement(source) ? source : undefined,
      cells: [], scope: undefined, sources: this.composer.sources, picture: 0, heard: false, text: false, content: "", siblings: "", after: undefined, again: false, changed: false, kept: false, gone: false, native: undefined, x: 0, y: 0, bars: 0, rows: undefined, motion: undefined, changes: undefined, shown: 0, checked: undefined, held: false, field: "", seed: "", box: undefined,
    };
    if (id === byId.length) byId.push(place); else byId[id] = place;
    this.fresh.push(place);
    if (kind === P_ELEMENT && isElement(source) && attributeOn(source, "autoFocus")) this.eager = place;
    return place;
  }
  drop(place: Place): void {
    place.gone = true;
    if (place.native !== undefined) { if (place.native.view !== 0) this.lostNatives.push(place.native); place.native = undefined; }
    if (place.motion !== undefined) { freeMotion(place.motion); place.motion = undefined; }
    this.endChanges(place);
    unwatchSignals(place.cells, place.id);
    if (place.scope !== undefined) releaseOwnerScope(place.scope);
    forgetId(place.id);
  }

  // Composes a signal or a component. A component that read nothing and owns nothing never changes on its own.
  slot(source: UINode, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean {
    if (isElement(source)) {
      const place = this.addPlace(P_SIGNAL, nodeEnd(), source, kind, above);
      place.element = undefined;
      place.cells = signalsOf(source);
      watchSignals(place.cells, place.id);
      return this.fill(place, source, parent);
    }
    if (isSignal(source)) {
      const place = this.addPlace(P_SIGNAL, nodeEnd(), source, kind, above);
      place.cells = [source.cell];
      watchSignals(place.cells, place.id);
      return this.fill(place, nodeFromSignal(source), parent);
    }
    const component = componentOf(source);
    return component !== undefined && this.component(component, source, parent, kind, above, false);
  }
  // `always`: it gets a place, because it is looked for again.
  component(component: UIComponentNode, source: UINode, parent: number, kind: StyleKind, above: SelectorNode | undefined, always: boolean): boolean {
    const old = this.find(component, kind);
    if (old >= 0) {
      const was = this.pool[old]!, stays = was.inside === kind || (!this.resizing && sameAround(this.book.sheet, was.inside.node, kind.node));
      return stays && (this.composer.plain || this.staysAlike(old, above)) ? this.keep(old, source, parent, kind) : this.composeAgain(was, component, parent, kind, above);
    }
    const early = takeEarlyRun(component), scope = early === undefined ? this.spare : early.scope, run = early === undefined ? runComponent(component, scope) : early.run;
    const owns = ownsSomething(scope);
    if (owns && early === undefined) this.spare = newOwnerScope();
    if (!always && !owns && run.cells.length === 0 && this.composer.plain) return this.composer.child(run.value, parent, kind, above);
    const place = this.addPlace(P_COMPONENT, nodeEnd(), source, kind, above);
    if (owns) place.scope = scope;
    this.watch(place, run);
    return this.fill(place, run.value, parent);
  }
  // The rows of a list. One in place of another goes on where that one was.
  list(source: UINode, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean {
    if (!isElement(source) || !isListContent(source)) return false;
    // In a grid the boxes that stand for the rows not in view would take cells, and in a table they would not widen the columns.
    if ((mem.readI32(styleOf(parent), S_FLAGS) & (F_GRID | F_TABLE)) !== 0) return false;
    let old: ListRows | undefined = undefined;
    for (const place of this.pool) if (place.rows !== undefined && place.rows.content.scrollOwner === source.scrollOwner) { old = place.rows; place.rows = undefined; }
    const place = this.addPlace(P_LIST, nodeEnd(), source, kind, above);
    place.element = undefined;
    place.rows = openRows(source, old, this.height);
    return this.fill(place, source, parent);
  }
  // The row before the first one that exists, for selectors: as it was if it existed until now, or else only how many there are before.
  rowBefore(place: Place, rows: ListRows): SelectorNode {
    const nobody: SelectorNode = { tagName: "", id: "", className: "", parent: place.above, siblingIndex: rows.start - 2 };
    let row = rows.was;
    for (const inner of this.pool) {
      if (inner.outer !== place) continue;
      if (row === rows.start - 1 && inner.after !== undefined) return { ...inner.after, previousSibling: nobody, siblingIndex: rows.start - 1 };
      row += 1;
    }
    return { ...nobody, siblingIndex: rows.start - 1 };
  }
  writeRows(place: Place, rows: ListRows, parent: number): boolean {
    const pool = this.pool, given: (UIComponentNode | undefined)[] = [];
    let outside = false;
    rows.single = true;
    this.composer.last = this.composer.plain || rows.start === 0 ? undefined : this.rowBefore(place, rows);
    this.composer.finish(this.composer.newNode(rows.before, parent, 0), false);
    for (let i = rows.start; i < rows.end; i++) {
      const row = rows.given[i - rows.was] ?? componentOf(rows.content.rowNode(i));
      given.push(row);
      if (row !== undefined && this.writeRow(row, rows.content.rowKeys[i] ?? "", i >= rows.was && i < rows.wasEnd ? pool : nothing, pool, parent, place)) outside = true;
      if (row === undefined || (this.composer.last?.siblingIndex ?? i) !== i) rows.single = false;
    }
    this.pool = pool;
    rows.was = rows.start;
    rows.wasEnd = rows.end;
    rows.given = given;
    this.composer.finish(this.composer.newNode(rows.after, parent, 0), false);
    return outside;
  }
  // POOL: where the row can be. ALL: where any row can.
  writeRow(row: UIComponentNode, _key: string, pool: Place[], _all: Place[], parent: number, place: Place): boolean {
    this.pool = pool;
    return this.component(row, row, parent, place.inside, place.above, true);
  }
  watch(place: Place, run: OwnedRun<UINode>): void {
    unwatchSignals(place.cells, place.id);
    place.cells = run.cells;
    watchSignals(place.cells, place.id);
  }
  fill(place: Place, content: UINode, parent: number): boolean {
    const at = nodeEnd(), outer = this.outer, sources = this.composer.sources;
    this.outer = place;
    this.composer.sources = place.sources;
    place.text = typeof content === "string" || typeof content === "number";
    // An element with signals in its attributes is already in its place.
    const outside = place.rows !== undefined ? this.writeRows(place, place.rows, parent) : place.kind === P_SIGNAL && content === place.source && isElement(content) ? this.composer.element(content, parent, place.inside, place.above)
      : this.composer.child(content, parent, place.inside, place.above);
    this.outer = outer;
    this.composer.sources = sources;
    if (nodeEnd() === at) this.composer.finish(this.composer.newNode(this.book.hiddenStyle(), parent, 0), false);
    place.count = (nodeEnd() - at) / NODE;
    if (!this.composer.plain) {
      place.content = content;
      place.after = this.composer.last;
      place.siblings = place.rows !== undefined ? "" : siblingsText(this.composer.last, place.before);
    }
    return outside;
  }

  // The component of what is being replaced that would give the same nodes: the same function with the same props, below the same
  // kind of parent. The very same one, as the rows of a list are, comes first. KIND: undefined while it is only counted.
  find(source: UIComponentNode, kind: StyleKind | undefined): number {
    if (this.pool.length === 0 || (this.composer.plain && this.resizing)) return -1;
    if (this.sorted !== this.pool) this.sortPool();
    if (kind !== undefined) this.composer.counted.length = 0;
    const same = this.among(this.own, source, source);
    if (same >= 0) return same;
    if (!this.poolMarked) this.markPool();
    const mark = this.markOf(source, false);
    if (mark < 0) return -1;
    const inside = kind === undefined ? -1 : this.numbers.of(kind, false), here = inside < 0 ? -1 : this.among(this.alikeHere, mark * 31 + inside, source);
    return here >= 0 ? here : this.among(this.alike, mark, source);
  }
  // The first of a chain that can be taken. One that no longer can leaves the chain, so that all the searches of a pool together pass by it once.
  among<K>(chains: Chains<K>, key: K, source: UIComponentNode): number {
    let before = -1, at = chains.first.get(key) ?? -1;
    while (at >= 0) {
      const place = this.pool[at]!, after = chains.next[at]!;
      candidatesSeen += 1;
      if (place.kept || place.changed || (this.composer.plain && !this.isWhole(at))) { if (before < 0) chains.first.set(key, after); else chains.next[before] = after; }
      else {
        const known = componentOf(place.source);
        if (known !== undefined && (known === source || sameComponent(known, source)) && !this.composer.counted.includes(at)) return at;
        before = at;
      }
      at = after;
    }
    return -1;
  }
  sortPool(): void {
    this.clearChains();
    this.sorted = this.pool;
    this.own.open(this.pool.length);
    // From the end, for the first of each chain to be the first of the pool.
    for (let i = this.pool.length - 1; i >= 0; i--) {
      const place = this.pool[i]!, known = place.kind === P_COMPONENT ? componentOf(place.source) : undefined;
      if (known !== undefined) this.own.add(known, i);
    }
  }
  // By what they are given, which reads all of it: only once something that is not there itself is looked for. The rows of a list that scrolls
  // are the very same ones.
  markPool(): void {
    this.poolMarked = true;
    this.alikeHere.open(this.pool.length);
    this.alike.open(this.pool.length);
    for (let i = this.pool.length - 1; i >= 0; i--) {
      const place = this.pool[i]!, known = place.kind === P_COMPONENT ? componentOf(place.source) : undefined;
      if (known === undefined) continue;
      const mark = this.markOf(known, true);
      this.alikeHere.add(mark * 31 + this.numbers.of(place.inside, true), i);
      this.alike.add(mark, i);
    }
  }
  // A number that the same function with the same key and props gives again. While looking (`write` off), -1 as soon as one of them is
  // something that no component of the pool has.
  markOf(node: UIComponentNode, write: boolean): number {
    let mark = this.numbers.of(node.component, write), part = mark < 0 ? -1 : this.numbers.of(node.key, write);
    if (part < 0) return -1;
    mark = (mark * 31 + part) % MARKS;
    const values: unknown[] = Object.values(node.props);
    for (const value of values) {
      part = this.numbers.of(value, write);
      if (part < 0) return -1;
      mark = (mark * 31 + part) % MARKS;
    }
    return mark;
  }
  clearChains(): void {
    if (this.sorted === nothing) return;
    this.sorted = nothing;
    this.own.clear();
    if (!this.poolMarked) return;
    this.poolMarked = false;
    this.alikeHere.clear();
    this.alike.clear();
    this.numbers.clear();
  }
  emptyPool(): void {
    this.pool = nothing;
    this.clearChains();
  }
  // Nothing in it changed or is somewhere else already.
  isWhole(index: number): boolean {
    const place = this.pool[index]!, end = place.node + place.count;
    for (let i = index + 1; i < this.pool.length; i++) {
      const inner = this.pool[i]!;
      if (inner.node >= end) break;
      if (inner.kept || inner.changed || inner.again) return false;
    }
    return true;
  }
  // With rules about places: whether the elements directly in it match the same ones where it goes now. If so they are told where that is.
  staysAlike(index: number, above: SelectorNode | undefined): boolean {
    const place = this.pool[index]!, first = addressOf(place.node), end = place.node + place.count, had: SelectorNode[] = [], now: SelectorNode[] = [];
    if (place.again || !this.isWhole(index)) return false;
    for (let n = place.after; n !== undefined && n !== place.before; n = n.previousSibling) had.push(n);
    const over = place.above, start = place.before;
    let left = had.length, before = this.composer.last;
    for (let c = first; c < addressOf(end); c += mem.readI32(c, N_SPAN) * NODE) {
      if ((mem.readI32(c, N_BITS) & B_ELEMENT) === 0) continue;
      left -= 1;
      if (left < 0) return false;
      const was = kindOfNode(c), node: SelectorNode = { ...had[left]!, stateBits: was.node.stateBits, parent: above, previousSibling: before, siblingIndex: before === undefined ? 0 : (before.siblingIndex ?? 0) + 1 };
      if (was.place < 0 || placeBits(this.book.sheet, node) !== was.place) return false;
      now.push(node);
      before = node;
    }
    if (left !== 0) return false;
    had.reverse();
    const moved = (n: SelectorNode | undefined): SelectorNode | undefined => { const at = n === undefined ? -1 : had.indexOf(n); return at < 0 ? n : now[at]; };
    for (let i = index; i < this.pool.length && this.pool[i]!.node < end; i++) {
      const inner = this.pool[i]!, direct = inner.node - mem.readI32(addressOf(inner.node), N_UP) < place.node;
      inner.above = direct && inner.above === over ? above : moved(inner.above);
      inner.before = direct && inner.before === start ? this.composer.last : moved(inner.before);
      inner.after = direct && inner.after === start ? this.composer.last : moved(inner.after);
    }
    this.composer.last = before;
    return true;
  }
  // The rules about places read more than the parent: what the component gave is kept, and its nodes are written again.
  composeAgain(old: Place, source: UIComponentNode, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean {
    const place = this.addPlace(P_COMPONENT, nodeEnd(), source, kind, above);
    place.scope = old.scope;
    place.cells = old.cells;
    unwatchSignals(old.cells, old.id);
    watchSignals(place.cells, place.id);
    old.scope = undefined;
    old.cells = [];
    old.kept = true;
    forgetId(old.id);
    old.gone = true;
    return this.fill(place, old.content, parent);
  }
  // Takes the nodes and the places of a component as they are. In another kind of parent they get their styles when everything is in place.
  keep(index: number, source: UINode, parent: number, kind: StyleKind): boolean {
    const place = this.pool[index]!, first = addressOf(place.node), at = newNodes(place.count), end = place.node + place.count, shift = numberOfNode(at) - place.node;
    mem.copy(at, first, place.count * NODE);
    mem.copy(nodeKinds + numberOfNode(at) * 4, nodeKinds + place.node * 4, place.count * 4);
    // The items in it may be in another order now.
    this.composer.marked = true;
    for (let n = first; n < first + place.count * NODE; n += NODE) { mem.writeI32(n, N_TEXT, 0); mem.writeI32(n, N_EXTRA, 0); }
    let outside = false;
    for (let c = at; c < nodeEnd(); c += mem.readI32(c, N_SPAN) * NODE) {
      mem.writeI32(c, N_UP, (c - parent) / NODE);
      if ((mem.readI32(styleOf(c), S_FLAGS) & (F_ABSOLUTE | F_FIXED)) !== 0 || (mem.readI32(c, N_BITS) & B_OUTSIDE) !== 0) outside = true;
    }
    if (place.inside !== kind) {
      this.rekind.push(place);
      for (let c = at; c < nodeEnd(); c += mem.readI32(c, N_SPAN) * NODE) mem.writeI32(c, N_BITS, mem.readI32(c, N_BITS) | B_MOVED);
    }
    place.source = source;
    place.outer = this.outer;
    for (let i = index; i < this.pool.length && this.pool[i]!.node < end; i++) {
      const inner = this.pool[i]!;
      inner.kept = true;
      inner.shift = shift;
      this.fresh.push(inner);
    }
    return outside;
  }

  marksSeen = -1;
  // A signal, maybe one of a page at work before this, or a picture.
  get late(): boolean { return this.marksSeen !== marks || this.touched.length > 0; }
  // Brings the page up to date with the signals. Returns whether anything changed.
  update(): boolean {
    let any = false;
    working = this;
    for (let round = 0; round < 8; round++) {
      const ids = takeChangedWatchers(), told: Place[] = [];
      for (const id of ids) { const place = byId[id]; if (place !== undefined) { place.changed = true; marks += 1; if (ownsNode(place.node)) told.push(place); } }
      for (const id of leftIds) freeIds.push(id);
      leftIds.length = 0;
      if (this.marksSeen === marks) break;
      // Only the few that a signal told, or whoever has a mark.
      const changed = told.length <= FEW && marks - this.marksSeen === told.length ? this.inOrder(told) : this.marked();
      this.marksSeen = marks;
      if (changed.length === 0) break;
      for (const place of changed) {
        if (place.gone || !(place.changed || place.again)) continue;
        const again = !place.changed, written = place.again;
        place.changed = false;
        place.again = false;
        if (again) this.replace(place, place.content); else this.refresh(place, written);
      }
      any = true;
      this.layout();
    }
    // A picture that arrived, with nothing else.
    if (this.touched.length > 0) { any = true; this.layout(); }
    return any;
  }
  // The size of a picture is known now: the boxes that show it are laid out again.
  pictureArrived(id: number): void {
    const picture = pictures[id];
    if (picture === undefined) return;
    const moving: ComputedStyle[] = [], end = this.root + mem.readI32(this.root, N_SPAN) * NODE;
    for (const place of this.moving) if (place.motion !== undefined) moving.push(place.motion.style);
    const styles = pictureKnown(id, picture.width, picture.height, moving);
    for (let n = this.root; n < end; n += NODE) if (styles.indexOf(mem.readI32(n, N_STYLE)) >= 0) this.touched.push(numberOfNode(n), numberOfNode(n - mem.readI32(n, N_UP) * NODE));
  }
  // How many pictures were there, or lost, when the app was last told.
  settled = 0;
  // The images the app was not told of yet, that are there or will never be.
  pictureNews(): Place[] {
    if (this.settled === picturesSettled) return nothing;
    this.settled = picturesSettled;
    const out: Place[] = [];
    for (const place of this.places) {
      if (place.picture === 0 || place.heard || pictures[place.picture]!.state === 0) continue;
      place.heard = true;
      out.push(place);
    }
    return out;
  }
  // A picture will never be there: the images that have a text for it show the text.
  pictureFailed(id: number, reason: string): void {
    pictureLost(id, reason);
    this.showAgain(id);
  }
  // One that was lost is on its way again, and the app hears what becomes of it. Its text stays until it is there.
  pictureTried(id: number): void {
    pictureWanted(id);
    for (const place of this.places) if (place.picture === id) place.heard = false;
  }
  // Composes again the images that have a text to show in place of a picture.
  showAgain(id: number): void {
    for (const place of this.places) {
      const around = place.outer;
      if (place.picture !== id || around === undefined || place.element === undefined || place.element.tagName !== "img" || attributeText(place.element, "alt").length === 0) continue;
      if (around.kind === P_PAGE || around.kind === P_LIST) { around.content = around.source; around.again = true; } else { around.changed = true; around.again = true; }
      marks += 1;
    }
  }
  // Whether a box of the page has the picture: nothing in it when neither the element nor one around it takes a place.
  pictureShows(id: number): boolean { return this.shown[id] === this.showing; }
  // By picture, the last time it was seen in a box that is not hidden.
  shown: number[] = [];
  showing = 0;
  // Finds which pictures the page shows now, all of them in one pass, for `pictureShows`, and how many device px each file of the app takes: all it
  // has where the box waits for its size, and where a transform may make it larger.
  seePictures(scale: number): void {
    const root = this.root, end = root + mem.readI32(root, N_SPAN) * NODE, shown = this.shown, now = this.showing + 1;
    this.showing = now;
    while (shown.length < pictures.length) shown.push(0);
    for (let n = nextShown(root, end, 0); n < end; n = nextShown(n + NODE, end, 0)) {
      const s = styleOf(n), behind = -mem.readI32(s, S_GRADIENT);
      if ((mem.readI32(s, S_PAINT) & L_PICTURE) !== 0) {
        const id = mem.readI32(s, S_PICTURE), picture = pictures[id];
        if (picture !== undefined) {
          shown[id] = now;
          if (!picture.far && picture.asked === 0) boxTakes(picture, n, enlarged(n, root) ? Infinity : scale / PX);
        }
      }
      if (behind > 0) for (const layer of backgrounds[behind]!.layers) {
        const id = layer.picture, picture = pictures[id];
        if (id === 0 || picture === undefined) continue;
        shown[id] = now;
        if (!picture.far) pictureTakes(picture, Infinity, Infinity);
      }
    }
  }
  // WRITTEN: its nodes are written again even if it gives the same.
  refresh(place: Place, written: boolean): void {
    const source = place.source;
    if (isSignal(source)) {
      const value = nodeFromSignal(source);
      if (!this.writeText(place, value)) this.replace(place, value);
      return;
    }
    if (isElement(source)) { this.replace(place, source); return; }
    const component = componentOf(source);
    if (component === undefined) return;
    const scope = place.scope ?? newOwnerScope();
    releaseOwnerScope(scope);
    const outer = this.outer;
    this.outer = place.outer;
    const run = this.runAgain(place, component, scope);
    this.outer = outer;
    place.scope = ownsSomething(scope) ? scope : undefined;
    this.watch(place, run);
    if (this.same && !written) return;
    this.replace(place, run.value);
  }
  // One text in place of another.
  writeText(place: Place, value: UINode): boolean {
    if (!place.text || place.count !== 1 || (typeof value !== "string" && typeof value !== "number")) return false;
    const at = addressOf(place.node), t = mem.readI32(at, N_TEXT), text = "" + value, style = place.inside.style;
    if (t === 0 || text.length === 0 || (style.flex && onlySpaces(text))) return false;
    sayText(t, text, style);
    if (!this.composer.plain) place.content = value;
    this.touched.push(place.node);
    this.choices?.rewritten(place.node, 1);
    return true;
  }

  replace(place: Place, content: UINode): void {
    const start = place.node, old = place.count, first = addressOf(start), parent = first - mem.readI32(first, N_UP) * NODE, from = numberOfNode(nodeEnd());
    const low = this.indexOf(place) + 1;
    let high = low;
    while (high < this.places.length && this.places[high]!.node < start + old) high += 1;
    const siblings = place.siblings;
    const had = this.places.slice(low, high), mark = scratchMark();
    this.pool = had;
    this.fresh = [];
    this.composer.last = place.before;
    let outside = this.fill(place, content, parent);
    const count = place.count, delta = count - old;
    for (const inner of this.fresh) if (inner.shift !== 0) { inner.node += inner.shift; inner.shift = 0; }
    this.carry(had, this.fresh);
    if (this.rekind.length > 0 && this.settleKinds()) outside = true;
    const leavers = this.leavers(had, parent, first, addressOf(from));
    for (const inner of had) if (!inner.kept) this.drop(inner);
    if (this.leaving.length > 0) this.leaving = this.leaving.filter((root) => !root.gone);
    this.emptyPool();
    this.written();
    const beside = this.statesIn(first, first + old * NODE), box = leavers.length === 0 && isOneBox(first, old, parent) ? first : 0;
    if (box !== 0) keepMeasures(box);
    releaseNodes(first, first + old * NODE);
    moveIn(start, old, from, count);
    for (let c = first; c < first + count * NODE; c += mem.readI32(c, N_SPAN) * NODE) mem.writeI32(c, N_UP, (c - parent) / NODE);
    if (delta < 0) this.composer.marked = true;
    // The lists of `layoutTouched` are the same when nothing of them was here, nothing is, and nothing after it went elsewhere.
    if (delta !== 0 || this.fresh.length !== had.length || had.some(isListed) || this.fresh.some(isListed)) this.moved = true;
    this.putFresh(low, high, start - from, delta);
    for (let o = place.outer; o !== undefined; o = o.outer) o.count += delta;
    this.settleParents(parent, first + count * NODE, delta, outside);
    this.touched.push(box !== 0 && isOneBox(first, count, parent) && takeMeasures(first) ? start : numberOfNode(parent));
    forgetLastFragment();
    this.besideAll(this.fresh);
    this.fresh = [];
    if (beside) this.beside(parent);
    for (const leaver of leavers) this.stay(leaver, leaver.parent >= from ? leaver.parent + start - from : leaver.parent);
    scratchReset(mark);
    this.choices?.rewritten(start, count);
    markersWanted?.(this, from, start);
    if (place.siblings === siblings) return;
    // The elements around it may match other rules now: whatever holds their parent is written again.
    let around = place.outer;
    while (around !== undefined && around.node > numberOfNode(parent)) around = around.outer;
    if (around === undefined) { around = place; while (around.outer !== undefined) around = around.outer; }
    around.again = true;
    marks += 1;
  }
  // Where a place is in `places`, which go by their nodes: those that begin at the same one are together. -1: it is of another page.
  indexOf(place: Place): number {
    const places = this.places;
    let low = 0, high = places.length;
    while (low < high) { const middle = (low + high) >> 1; if (places[middle]!.node < place.node) low = middle + 1; else high = middle; }
    for (; low < places.length && places[low]!.node === place.node; low++) if (places[low] === place) return low;
    return -1;
  }
  marked(): Place[] {
    placesLooked += this.places.length;
    return this.places.filter((place) => place.changed || place.again);
  }
  // Those of this page, as they are in it: who is around comes first.
  inOrder(some: Place[]): Place[] {
    const at: number[] = [];
    for (const place of some) { const i = this.indexOf(place); if (i >= 0 && !at.includes(i)) at.push(i); }
    placesLooked += at.length;
    return at.sort((a, b) => a - b).map((i) => this.places[i]!);
  }
  // `fresh` in place of those from LOW to HIGH. BY: how far its nodes go; DELTA: those of the places after. As many as before: the others stay where they are.
  putFresh(low: number, high: number, by: number, delta: number): void {
    const fresh = this.fresh, places = this.places;
    for (const inner of fresh) { inner.node += by; inner.kept = false; }
    if (delta !== 0) for (let i = high; i < places.length; i++) places[i]!.node += delta;
    if (fresh.length === high - low) { for (let i = 0; i < fresh.length; i++) places[low + i] = fresh[i]!; return; }
    const next = places.slice(0, low);
    for (const inner of fresh) next.push(inner);
    for (let i = high; i < places.length; i++) next.push(places[i]!);
    this.places = next;
  }
  // Gives what was kept in another kind of parent the styles it has there. Returns whether something in it is out of the flow.
  settleKinds(): boolean {
    let any = false;
    for (const place of this.rekind) {
      const at = this.fresh.indexOf(place), first = addressOf(place.node), end = place.node + place.count, parent = first - mem.readI32(first, N_UP) * NODE, from = place.inside, inside = kindOfNode(parent);
      this.rest(at, end, this.fresh);
      for (let c = first; c < addressOf(end); c += mem.readI32(c, N_SPAN) * NODE) {
        const moved: number[] = [];
        mem.writeI32(c, N_BITS, mem.readI32(c, N_BITS) & ~B_MOVED);
        if ((mem.readI32(c, N_BITS) & B_ELEMENT) === 0) restyleText(c, from.style, inside.style, moved);
        else { const kind = kindOfNode(c); restyle(this.book, c, this.book.kindLike(kind, inside, kind.node.stateBits ?? 0), moved); }
        forgetInk(c, this.root);
        if (moved.length > 0 && this.resettle(c, moved)) any = true;
      }
      this.follow(at, end, this.fresh, true);
      this.placeNew(place, at);
    }
    this.rekind = [];
    return any;
  }
  // An element with no place that something can happen to now needs one: what holds it is written again.
  placeNew(place: Place, at: number): void {
    const end = place.node + place.count;
    let i = at;
    for (let c = place.node; c < end; c++) {
      while (i < this.fresh.length && (this.fresh[i]!.node < c || (this.fresh[i]!.node === c && this.fresh[i]!.kind !== P_ELEMENT))) i += 1;
      if ((i < this.fresh.length && this.fresh[i]!.node === c) || (mem.readI32(addressOf(c), N_BITS) & B_ELEMENT) === 0 || !this.happens(addressOf(c))) continue;
      if (this.composer.plain) place.changed = true;
      place.again = true;
      marks += 1;
      return;
    }
  }
  // Whether something can happen to an element of this kind, whatever the app asks of it.
  happens(node: number): boolean {
    const kind = kindOfNode(node);
    return kind.reacts !== 0 || kind.style.until > 0 || kind.style.turns !== undefined || (mem.readI32(styleOf(node), S_FLAGS) & (F_PAN_X | F_PAN_Y)) !== 0
      // A gesture stops at a box that keeps its scroll, so it has to find it, also one that hides what goes past.
      || keptScroll(styleOf(node)) !== 0;
  }
  // The elements among these places that stay a little longer than the app has them, copied to the scratch. `fresh`: what replaces them.
  leavers(had: Place[], parent: number, first: number, fresh: number): Leaver<Place>[] {
    const out: Leaver<Place>[] = [];
    let end = 0;
    for (let i = 0; i < had.length; i++) {
      const place = had[i]!, source = place.source;
      if (place.kept || place.kind !== P_ELEMENT || place.node < end || !isElement(source) || source.props.leaveClassName === undefined) continue;
      const n = addressOf(place.node), again = place.element === undefined;
      if ((again && this.leaving.indexOf(place) < 0) || !mayStay(n) || this.fresh.some((now) => now.kind === P_ELEMENT && now.element !== undefined && sameElement(now.element, source))) continue;
      if (this.goesOn(i, had, source)) continue;
      const to = twinOf(n - mem.readI32(n, N_UP) * NODE, parent, first, fresh, nodeEnd());
      if (to === 0) continue;
      const count = mem.readI32(n, N_SPAN), kept = scratchTake(count * (NODE + 4)), places: Place[] = [];
      end = place.node + count;
      mem.copy(kept, n, count * NODE);
      mem.copy(kept + count * NODE, nodeKinds + place.node * 4, count * 4);
      // What they have of their own goes with them.
      for (let c = n; c < n + count * NODE; c += NODE) { mem.writeI32(c, N_TEXT, 0); mem.writeI32(c, N_EXTRA, 0); }
      for (let k = i; k < had.length && had[k]!.node < end; k++) if (had[k]!.kind === P_ELEMENT && !had[k]!.kept) places.push(this.shadow(had[k]!));
      out.push({ parent: numberOfNode(to), count, kept, places, start: place.node, leaves: again ? "" : leaveClassOf(source) });
    }
    // The last one first: where the others go does not move.
    return out.length < 2 ? out : out.sort((a, b) => b.parent - a.parent);
  }
  // Whether an element is still there with another class: what took its place leaves in the same way, and is not one that was there beside it.
  private goesOn(i: number, had: Place[], source: UIElement): boolean {
    const now = this.fresh[this.twinIn(i, had, this.fresh, [])]?.element;
    return now !== undefined && leaveClassOf(now) === leaveClassOf(source) && !had.some((other, k) => k !== i && other.element !== undefined && sameElement(other.element, now));
  }
  // What goes on of a place whose element left: how it looks. The signals and the handlers do not.
  shadow(old: Place): Place {
    const eager = this.eager, fresh = this.fresh;
    this.fresh = [];
    const place = this.addPlace(P_ELEMENT, addressOf(old.node), old.source, old.inside, old.above);
    this.fresh = fresh;
    this.eager = eager;
    place.element = undefined;
    place.x = old.x;
    place.y = old.y;
    place.motion = old.motion;
    place.changes = old.changes;
    place.shown = old.shown;
    old.motion = undefined;
    old.changes = undefined;
    for (const top of this.tops) if (top.place === old) top.place = place;
    if (old.native !== undefined) { place.native = old.native; old.native = undefined; this.natives.push(place); }
    return place;
  }
  // Puts one back, as the last thing in a node, and starts what its class says.
  stay(leaver: Leaver<Place>, parent: number): void {
    const p = addressOf(parent), start = parent + mem.readI32(p, N_SPAN), from = numberOfNode(nodeEnd()), { count, kept, places } = leaver, root = places[0]!;
    const at = newNodes(count);
    mem.copy(at, kept, count * NODE);
    mem.copy(nodeKinds + from * 4, kept + count * NODE, count * 4);
    mem.writeI32(at, N_UP, start - parent);
    for (let n = at; n < at + count * NODE; n += NODE) mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | B_LEAVING);
    mem.writeI32(at, N_BITS, (mem.readI32(at, N_BITS) | B_STALE) & ~(B_SIZES | B_USED | B_LEARNED));
    moveIn(start, 0, from, count);
    const outer = this.shift(start, parent, count);
    for (const place of places) { place.node += start - leaver.start; place.outer = outer; }
    let next = this.places.findIndex((place) => place.node >= start);
    if (next < 0) next = this.places.length;
    this.places.splice(next, 0, ...places);
    this.leaving.push(root);
    this.composer.marked = true;
    this.settleParents(p, addressOf(start + count), count, true);
    this.touched.push(parent);
    this.moved = true;
    if (leaver.leaves.length > 0) this.dress(root, leaver.leaves);
    if (!this.stillMoves(root)) this.takeOut(root);
  }
  // Nodes came in at `start`, the last ones in `parent`, or went. Returns the innermost place around them.
  shift(start: number, parent: number, delta: number): Place | undefined {
    let outer: Place | undefined = undefined;
    for (const place of this.places) {
      if (place.node >= start) place.node += delta;
      else if (place.kind !== P_ELEMENT && place.node <= parent && parent < place.node + place.count) { place.count += delta; outer = place; }
    }
    for (let i = 0; i < this.touched.length; i++) if (this.touched[i]! >= start) this.touched[i] = this.touched[i]! + delta;
    return outer;
  }
  // Gives an element that leaves one more class, and a place to what only moves with it.
  dress(root: Place, extra: string): void {
    const n = addressOf(root.node), end = root.node + mem.readI32(n, N_SPAN), moved: number[] = [], at = this.places.indexOf(root);
    this.rest(at, end, this.places);
    restyle(this.book, n, this.book.kindWith(kindOfNode(n), kindOfNode(n - mem.readI32(n, N_UP) * NODE), extra), moved);
    // One that leaves gets no marker now.
    unmarked.length = 0;
    this.follow(at, end, this.places, true);
    forgetInk(n, this.root);
    if (moved.length > 0) this.relayout(n, moved);
    for (let c = root.node, i = at; c < end; c++) {
      while (i < this.places.length && this.places[i]!.node < c) i += 1;
      const node = addressOf(c), known = i < this.places.length && this.places[i]!.node === c;
      if (known || (mem.readI32(node, N_BITS) & B_ELEMENT) === 0 || kindOfNode(node).style.until <= 0) continue;
      const place = this.addPlace(P_ELEMENT, node, "", kindOfNode(node), undefined);
      place.outer = root.outer;
      this.fresh = [];
      this.places.splice(i, 0, place);
    }
  }
  // Whether something in an element that leaves is still on its way. What repeats forever does not hold it.
  stillMoves(root: Place): boolean {
    if (this.isHidden(root.node)) return false;
    const end = root.node + mem.readI32(addressOf(root.node), N_SPAN);
    return this.places.some((place) => place.node >= root.node && place.node < end && (place.changes !== undefined
      || (place.motion === undefined ? place.inside.style.until > 0 && place.inside.style.until < Infinity : !place.motion.done && place.motion.kind.style.until < Infinity)));
  }
  takeOut(root: Place): void {
    const start = root.node, first = addressOf(start), count = mem.readI32(first, N_SPAN), parent = first - mem.readI32(first, N_UP) * NODE;
    this.leaving.splice(this.leaving.indexOf(root), 1);
    this.places = this.places.filter((place) => {
      const inside = place.node >= start && place.node < start + count;
      if (inside) this.drop(place);
      return !inside;
    });
    releaseNodes(first, first + count * NODE);
    moveIn(start, count, numberOfNode(nodeEnd()), 0);
    this.shift(start, numberOfNode(parent), -count);
    this.settleParents(parent, addressOf(start), -count, false);
    this.touched.push(numberOfNode(parent));
    this.moved = true;
    this.composer.marked = true;
  }
  // Those whose animation ended go, or every one.
  endLeaving(all: boolean): void { for (const root of this.leaving.slice()) if (all || !this.stillMoves(root)) this.takeOut(root); }

  // The boxes around a range that went from one size to another: what follows it starts at `after`.
  settleParents(parent: number, after: number, delta: number, outside: boolean): void {
    let a = parent, next = after, split = true, lines = true;
    for (;;) {
      const end = a + (mem.readI32(a, N_SPAN) + delta) * NODE;
      if (delta !== 0) {
        mem.writeI32(a, N_SPAN, mem.readI32(a, N_SPAN) + delta);
        for (let c = next; c < end; c += mem.readI32(c, N_SPAN) * NODE) mem.writeI32(c, N_UP, mem.readI32(c, N_UP) + delta);
      }
      if (outside) mem.writeI32(a, N_BITS, mem.readI32(a, N_BITS) | B_OUTSIDE);
      if (split) split = this.splitAgain(a);
      if (lines && (mem.readI32(styleOf(a), S_FLAGS) & (F_INLINE | F_ATOMIC)) === F_INLINE) {
        unplace(a);
      } else lines = false;
      if (a === this.root) return;
      next = end;
      a -= mem.readI32(a, N_UP) * NODE;
    }
  }
  // An inline that has a block in it now, or no longer has one. Returns whether its parent may be another.
  splitAgain(n: number): boolean {
    const kind = kindList[mem.readI32(nodeKinds, numberOfNode(n) * 4)];
    if (kind === undefined || n === this.root || (mem.readI32(styleTable, kind.style.id * STYLE + S_FLAGS) & (F_INLINE | F_ATOMIC)) !== F_INLINE) return false;
    const was = mem.readI32(n, N_STYLE);
    mem.writeI32(n, N_STYLE, kind.style.id);
    const now = holdsBlock(n) ? splitStyle(kind.style.id) : kind.style.id;
    mem.writeI32(n, N_STYLE, was);
    // It may show a record of its own, that is on its way to that one.
    if (now === was || (now === kind.style.id && (mem.readI32(styleOf(n), S_FLAGS) & (F_INLINE | F_ATOMIC)) === F_INLINE)) return false;
    // It kept lines as one and margins as the other.
    releaseExtra(n);
    mem.writeI32(n, N_EXTRA, 0);
    mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) & ~B_ESCAPES);
    mem.writeI32(n, N_STYLE, now);
    if (now === kind.style.id) unplace(n);
    return true;
  }
  // What the person did to an element goes on in the one that took its place: the one with the same id, or the same in what its parent became.
  // With another `key` it is another element.
  carry(from: Place[], to: Place[]): void {
    const twins: number[] = [];
    for (let i = 0; i < from.length; i++) {
      const old = from[i]!, e = old.element;
      if (old.kept || e === undefined) continue;
      const states = (old.inside.node.stateBits ?? 0) & SELECTOR_STATE_INTERACTION_MASK;
      if (old.x === 0 && old.y === 0 && states === 0 && (e.tagName !== "select" || old.field === "") && old.picture === 0 && old.motion === undefined && old.changes === undefined && old.inside.style.turns === undefined && old.checked === undefined && old.box === undefined && !old.held && old.native === undefined && this.eager === undefined) continue;
      const next = to[this.twinIn(i, from, to, twins)];
      if (next === undefined) continue;
      if (this.eager === next) this.eager = undefined;
      if (next.picture === old.picture) next.heard = old.heard;
      if (old.native !== undefined && next.native !== undefined) carryNative(old.native, next.native);
      next.bars = old.bars;
      // The option a person chose of an uncontrolled <select>.
      if (e.tagName === "select") next.field = old.field;
      next.box = old.box;
      next.x = old.x;
      next.y = old.y;
      // What the app says now of a <details> is stronger than what the person did, when it is something else than before.
      if (old.checked !== undefined && openOf(e) === openOf(next.element!)) {
        const bit = e.tagName === "details" || e.tagName === "select" ? SELECTOR_STATE_OPEN : SELECTOR_STATE_CHECKED;
        next.checked = old.checked;
        this.restate(next, old.checked ? bit : 0, bit, to, false);
      }
      if (states !== 0) this.restate(next, states, 0, to, false);
      if (!this.resizing) this.begin(next, old.inside.style, mem.readI32(addressOf(old.node), N_STYLE), old.changes);
      if (old.motion !== undefined && sameAnimation(old.motion.kind.style, next.inside.style)) this.startMotion(next, old.motion.born, old.motion.turn);
      if (!old.held) continue;
      next.held = true;
      next.field = old.field;
      next.seed = old.seed;
      this.onCarry?.(old, next);
    }
  }
  // Told when an element took the place of one that was held.
  onCarry: ((from: Place, to: Place) => void) | undefined = undefined;

  // Gives an element states and takes others from it. Returns whether anything looks different now.
  setState(place: Place, set: number, clear: number): boolean {
    const n = addressOf(place.node), moved = this.restate(place, set, clear, this.places, true);
    if (moved === undefined) return false;
    forgetInk(n, this.root);
    if (moved.length > 0) this.relayout(n, moved);
    if (this.book.sheet.beside !== 0) this.beside(n - mem.readI32(n, N_UP) * NODE);
    markersWanted?.(this, 0, 0);
    return true;
  }
  // Whether one of these elements has a state that those after it look at.
  statesIn(first: number, end: number): boolean {
    const bits = this.book.sheet.beside;
    if (bits !== 0) for (let c = first; c < end; c += mem.readI32(c, N_SPAN) * NODE) if ((mem.readI32(c, N_BITS) & B_ELEMENT) !== 0 && ((kindOfNode(c).node.stateBits ?? 0) & bits) !== 0) return true;
    return false;
  }
  // The same for what was just written, that got its states after.
  besideAll(places: Place[]): void {
    const bits = this.book.sheet.beside;
    if (bits !== 0) for (const place of places) if (place.kind === P_ELEMENT && ((place.inside.node.stateBits ?? 0) & bits) !== 0) this.beside(addressOf(place.node) - mem.readI32(addressOf(place.node), N_UP) * NODE);
  }
  // The elements directly in one, when rules look at the states of those before them.
  beside(parent: number): void {
    const end = parent + mem.readI32(parent, N_SPAN) * NODE, inside = kindOfNode(parent), places = this.places;
    let count = 0, at = 0, before: SelectorNode | undefined = undefined;
    for (let c = parent + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) if ((mem.readI32(c, N_BITS) & (B_ELEMENT | B_LEAVING)) === B_ELEMENT && !isMade(c)) count += 1;
    while (at < places.length && places[at]!.node <= numberOfNode(parent)) at += 1;
    const above: SelectorNode = { ...inside.node, childCount: count };
    for (let c = parent + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
      const number = numberOfNode(c), after = number + mem.readI32(c, N_SPAN);
      // What a signal or a component gives here is written after these.
      for (; at < places.length && places[at]!.node === number && places[at]!.kind !== P_ELEMENT; at++) places[at]!.before = before;
      if ((mem.readI32(c, N_BITS) & (B_ELEMENT | B_LEAVING)) === B_ELEMENT && !isMade(c)) {
        const kind = kindOfNode(c), node: SelectorNode = { ...kind.node, parent: above, previousSibling: before, siblingIndex: before === undefined ? 0 : (before.siblingIndex ?? 0) + 1 }, now = this.book.kindOf(inside, node);
        before = node;
        if (now !== kind) {
          const moved: number[] = [];
          this.rest(at, after, places);
          restyle(this.book, c, now, moved);
          this.follow(at, after, places, true);
          forgetInk(c, this.root);
          if (moved.length > 0) this.relayout(c, moved);
        }
      }
      while (at < places.length && places[at]!.node < after) at += 1;
    }
  }
  // Undefined: it had them already. Otherwise the nodes that are laid out in another way.
  // TURNS: what changes may take time.
  restate(place: Place, set: number, clear: number, places: Place[], turns: boolean): number[] | undefined {
    const n = addressOf(place.node), kind = kindOfNode(n), was = kind.node.stateBits ?? 0, bits = (was & ~clear) | set;
    if (bits === was) return undefined;
    const moved: number[] = [], parent = kindOfNode(n - mem.readI32(n, N_UP) * NODE), end = place.node + mem.readI32(n, N_SPAN);
    const at = places.indexOf(place);
    this.rest(at, end, places);
    restyle(this.book, n, this.book.kindLike(kind, parent, bits), moved);
    this.follow(at, end, places, turns);
    return moved;
  }
  // The places from one on, up to a node, after the elements around them got other kinds.
  follow(from: number, end: number, places: Place[], turns: boolean): void {
    for (let i = from; i < places.length && places[i]!.node < end; i++) {
      const inner = places[i]!, at = addressOf(inner.node);
      const own = kindOfNode(inner.kind === P_ELEMENT ? at : at - mem.readI32(at, N_UP) * NODE);
      const was = inner.inside.style;
      if (own === inner.inside) { if (inner.changes !== undefined) this.showOwn(inner, inner.changes); continue; }
      inner.inside = own;
      if (inner.above !== undefined) inner.above = withStates(inner.above, own.node);
      if (inner.motion !== undefined) { const same = sameAnimation(inner.motion.kind.style, own.style); this.startMotion(inner, same ? inner.motion.born : -1, same ? inner.motion.turn : -1); }
      if (inner.kind === P_ELEMENT && own.style.until > 0 && this.moving.indexOf(inner) < 0) this.moving.push(inner);
      if (turns && inner.kind === P_ELEMENT) this.begin(inner, was, inner.shown, inner.changes);
    }
  }
  relayout(n: number, moved: number[]): void {
    const parent = n - mem.readI32(n, N_UP) * NODE;
    this.resettle(n, moved);
    // Its brothers may be on their way too.
    if (this.touched.indexOf(numberOfNode(parent)) < 0) this.touched.push(numberOfNode(parent));
  }
  // The same without laying anything out. Returns whether one of them is out of the flow.
  resettle(n: number, moved: number[]): boolean {
    const parent = n - mem.readI32(n, N_UP) * NODE;
    let outside = false;
    for (let i = moved.length - 1; i >= 0; i--) {
      // It may be a block now, or no longer one.
      const at = moved[i]!;
      if ((mem.readI32(at, N_BITS) & B_ELEMENT) !== 0) this.splitAgain(at);
      for (let p = at, more = true; more && p !== n;) { p -= mem.readI32(p, N_UP) * NODE; more = this.splitAgain(p); }
      staleUpTo(at, parent);
      // The inlines it is in have no lines if it was all they had.
      for (let p = at; p > n;) { p -= mem.readI32(p, N_UP) * NODE; if ((mem.readI32(styleOf(p), S_FLAGS) & (F_INLINE | F_ATOMIC)) !== F_INLINE) break; unplace(p); }
      if ((mem.readI32(styleOf(at), S_FLAGS) & (F_ABSOLUTE | F_FIXED)) === 0) continue;
      outside = true;
      // Those between it and `n` have to say so too, or `out-of-flow.ts` goes past them.
      for (let p = at; p > n;) { p -= mem.readI32(p, N_UP) * NODE; mem.writeI32(p, N_BITS, mem.readI32(p, N_BITS) | B_OUTSIDE); }
    }
    this.settleParents(parent, n + mem.readI32(n, N_SPAN) * NODE, 0, outside);
    return outside;
  }

  // Writes what a field shows, and returns whether it is something else. The hint is a style and a state of its own.
  showField(place: Place, value: string): boolean {
    const e = place.element;
    if (e === undefined) return false;
    const shown = fieldShows(e, value), n = addressOf(place.node), at = n + NODE;
    this.setState(place, shown.hint && shown.text !== " " ? SELECTOR_STATE_PLACEHOLDER_SHOWN : 0, SELECTOR_STATE_PLACEHOLDER_SHOWN);
    if (e.tagName === "textarea") return this.showLines(place, shown.text, shown.hint);
    const own = kindOfNode(n).style, style = shown.hint ? hintTextStyle(own) : bareTextStyle(own), t = mem.readI32(at, N_TEXT);
    if (textContent[t] === cased(shown.text, own.letterCase) && mem.readI32(at, N_STYLE) === style) return false;
    mem.writeI32(at, N_STYLE, style);
    sayText(t, shown.text, own);
    this.touched.push(place.node + 1);
    return true;
  }
  // The same for a textarea, one node for each paragraph: only those that are not as before are measured again, and the nodes that
  // come or go are those of the paragraphs that came or went.
  showLines(place: Place, text: string, hint: boolean): boolean {
    const n = addressOf(place.node), own = kindOfNode(n).style, style = hint ? lineHintTextStyle(own) : lineTextStyle(own);
    const had = mem.readI32(n, N_SPAN) - 1, lines = shownLines(text);
    const same = (node: number, line: number): boolean => {
      const c = n + (1 + node) * NODE;
      return mem.readI32(c, N_STYLE) === style && textContent[mem.readI32(c, N_TEXT)] === cased(lines[line]!, own.letterCase);
    };
    const most = Math.min(had, lines.length);
    let head = 0, tail = 0;
    while (head < most && same(head, head)) head += 1;
    if (head === had && had === lines.length) return false;
    while (tail < most - head && same(had - 1 - tail, lines.length - 1 - tail)) tail += 1;
    const olds = had - head - tail, news = lines.length - head - tail, kept = Math.min(olds, news);
    for (let i = head; i < head + kept; i++) {
      const c = n + (1 + i) * NODE;
      mem.writeI32(c, N_STYLE, style);
      sayText(mem.readI32(c, N_TEXT), lines[i]!, own);
      this.touched.push(place.node + 1 + i);
    }
    if (olds === news) return true;
    const at = place.node + 1 + head + kept, old = olds - kept, count = news - kept, from = numberOfNode(nodeEnd());
    for (let i = 0; i < count; i++) {
      const made = this.composer.newNode(style, n, 0);
      this.composer.writeContent(made, lines[head + kept + i]!, own);
      this.composer.finish(made, false);
    }
    releaseNodes(addressOf(at), addressOf(at + old));
    moveIn(at, old, from, count);
    for (let i = 0; i < count; i++) mem.writeI32(addressOf(at + i), N_UP, head + kept + i + 1);
    this.shift(at + old, place.node, count - old);
    this.settleParents(n, addressOf(at + count), count - old, false);
    this.touched.push(place.node);
    this.moved = true;
    return true;
  }
  // The page again, for a window of another size: what a person did to it goes on.
  resize(book: StyleBook, width: number, height: number): void {
    this.endLeaving(true);
    const app = this.places[0]!.source, old = this.places;
    this.pool = this.poolOf(old);
    if (!this.loose) this.letGo();
    undoNodes(this.root);
    if (!this.loose && startsLooks()) resetLooks();
    this.loose = false;
    for (const place of this.pool) if (place.rows !== undefined) newSpacers(place.rows);
    this.book = book;
    this.composer.book = book;
    this.composer.top = undefined;
    this.width = width;
    this.height = height;
    this.places = [];
    this.resizing = true;
    this.root = this.write(app);
    this.emptyPool();
    const page = this.places[0]!;
    page.x = old[0]!.x;
    page.y = old[0]!.y;
    this.carry(old, this.places);
    this.resizing = false;
    // Their records went with the rest.
    for (const place of old) { place.motion = undefined; place.changes = undefined; this.drop(place); }
    this.besideAll(this.places);
    markersWanted?.(this, 0, 0);
    this.touched = [];
    layoutTree(this.root, width * PX, height * PX);
    this.layout();
  }

  // Its nodes hold nothing outside their records any more, not even a style: it has to be composed again before anything else.
  loose = false;
  letGo(): void { releaseNodes(this.root, this.root + mem.readI32(this.root, N_SPAN) * NODE); }
  resizing = false;
  // The elements from a place on, up to a node, show the records of their kinds until they get others. What they showed is noted.
  rest(from: number, end: number, places: Place[]): void {
    if (!this.book.sheet.turns) return;
    for (let i = from; i < places.length && places[i]!.node < end; i++) {
      const place = places[i]!;
      if (place.kind !== P_ELEMENT) continue;
      place.shown = mem.readI32(addressOf(place.node), N_STYLE);
      if (place.changes !== undefined) this.showBase(place, place.changes);
    }
  }
  // The records of its own in place of those they stand for, in the element and in what is inside it, or the other way round.
  showOwn(place: Place, changes: Changes): void { this.exchange(place, changes.bases, changes.own); }
  showBase(place: Place, changes: Changes): void { this.exchange(place, changes.own, changes.bases); }
  exchange(place: Place, from: number[], to: number[]): void {
    const n = addressOf(place.node), end = from.length === 1 ? n + NODE : n + mem.readI32(n, N_SPAN) * NODE;
    for (let c = n; c < end; c += NODE) {
      const at = from.indexOf(mem.readI32(c, N_STYLE));
      if (at >= 0 && (at > 0 || c === n)) mem.writeI32(c, N_STYLE, to[at]!);
    }
  }
  // An element showed the record `shown`, of a style that was `was`, and has another one now: what takes time starts, or turns back.
  begin(place: Place, was: ComputedStyle, shown: number, old: Changes | undefined): void {
    const now = place.inside.style, n = addressOf(place.node);
    if (now.turns === undefined && old === undefined) return;
    const base = mem.readI32(n, N_STYLE), tell = (code: number, name: string, seconds: number): void => { this.events.push({ place, code, name, seconds }); };
    const list = changesFor(old, styleTable + shown * STYLE, wordsOf(was), styleTable + base * STYLE, wordsOf(now), now.turns, this.now, tell);
    if (old !== undefined && old === place.changes) { place.changes = undefined; freeChanges(old); }
    if (list.length === 0) return;
    const changes: Changes = { list, bases: [base], own: [newStyle()], says: [0], looks: newLooks(), turn: now.turn, shadow: now.shadow, filter: now.filter, backdrop: now.backdrop, origin: now.origin, fontSize: now.fontSize, axis: now.axis };
    const inside = changesInside(list);
    if (inside !== 0) this.ownInside(n, inside, changes);
    place.changes = changes;
    showChanges(changes);
    this.showOwn(place, changes);
    if (this.changing.indexOf(place) < 0) this.changing.push(place);
  }
  // The records of what is inside and takes something from the element.
  ownInside(n: number, says: number, changes: Changes): void {
    const end = n + mem.readI32(n, N_SPAN) * NODE;
    for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
      const element = (mem.readI32(c, N_BITS) & B_ELEMENT) !== 0, takes = element ? says & ~kindOfNode(c).style.says : says, id = mem.readI32(c, N_STYLE);
      if (takes === 0) continue;
      if (changes.bases.indexOf(id, 1) < 0 && changes.own.indexOf(id) < 0) { changes.bases.push(id); changes.own.push(newStyle()); changes.says.push(takes); }
      if (element) this.ownInside(c, takes, changes);
    }
  }
  endChanges(place: Place): void {
    const changes = place.changes;
    if (changes === undefined) return;
    place.changes = undefined;
    freeChanges(changes);
  }
  // Moves what is on its way to an instant. Returns whether something goes on after it.
  tickChanges(now: number): boolean {
    const places = this.changing;
    if (places.length === 0) return false;
    this.changing = [];
    for (const place of places) {
      const changes = place.changes;
      if (place.gone || changes === undefined || this.changing.indexOf(place) >= 0) continue;
      const n = addressOf(place.node), held = scratchMark(), before = scratchTake(STYLE), text = changesText(changes);
      // Its record says where a part of what is around it is kept, and that is written over.
      const parts = changes.list.some((c) => c.word >= 0);
      mem.copy(before, styleOf(n), STYLE);
      const goes = writeChanges(changes, now, (code: number, name: string, seconds: number): void => { this.events.push({ place, code, name, seconds }); });
      const moved = parts || !sameLayout(before, styleOf(n)), list: number[] = moved ? [n] : [];
      scratchReset(held);
      if (text) for (let c = n + NODE; c < n + mem.readI32(n, N_SPAN) * NODE; c += NODE) if (changes.own.indexOf(mem.readI32(c, N_STYLE)) > 0) list.push(c);
      if (goes) this.changing.push(place); else { this.showBase(place, changes); this.endChanges(place); }
      forgetInk(n, this.root);
      if (list.length > 0) this.relayout(n, list);
    }
    return this.changing.length > 0;
  }

  startMotion(place: Place, born: number, turn: number): void {
    const n = addressOf(place.node), kind = place.inside, old = place.motion;
    if (kind.style.until <= 0) { place.motion = undefined; return; }
    const parent = kindOfNode(n - mem.readI32(n, N_UP) * NODE).style;
    place.motion = { style: old?.style ?? firstStyle(), kind, parent, matched: matchedRules(this.book.sheet, kind.node), looks: old?.looks ?? newLooks(), born, done: false, turn, waits: false };
    if (born >= 0) this.carried.push(place);
  }
  // Moves the animations to an instant, in ms. Returns whether any goes on after it.
  tick(now: number): boolean {
    this.now = now;
    const later = this.events.length;
    let goes = false;
    for (const place of this.moving) {
      if (place.gone) continue;
      if (place.motion === undefined) this.startMotion(place, -1, -1);
      const motion = place.motion;
      if (motion === undefined) continue;
      // It begins again when it is displayed.
      if (this.isHidden(place.node)) { motion.born = -1; motion.done = false; motion.turn = -1; motion.waits = false; continue; }
      if (motion.done) continue;
      if (motion.born < 0) motion.born = now;
      this.showInstant(place, motion, now - motion.born);
      this.tellMotion(place, motion, now - motion.born);
      if (now - motion.born >= motion.kind.style.until) motion.done = true; else goes = true;
    }
    const told = this.events.splice(later);
    if (this.tickChanges(now)) goes = true;
    for (const event of told) this.events.push(event);
    this.endLeaving(false);
    return goes;
  }
  showInstant(place: Place, motion: Motion, time: number): void {
    const changes = place.changes;
    if (changes !== undefined) this.showBase(place, changes);
    this.moveOn(place, motion, time);
    if (changes !== undefined) { changes.bases[0] = mem.readI32(addressOf(place.node), N_STYLE); this.showOwn(place, changes); }
  }
  // The elements that were made again in the middle of an animation, or after it. They begin with its first instant: they go to the one the person
  // sees with the layout, not with the next frame, because a click may come before it.
  private carried: Place[] = [];
  private catchUp(): void {
    if (this.carried.length === 0) return;
    const list = this.carried;
    this.carried = [];
    for (const place of list) if (!place.gone && place.motion !== undefined && place.motion.born >= 0 && !this.isHidden(place.node)) this.showInstant(place, place.motion, this.now - place.motion.born);
  }
  // Whether it, or something around it, is not displayed.
  isHidden(node: number): boolean {
    let n = addressOf(node);
    while ((mem.readI32(styleOf(n), S_FLAGS) & F_NONE) === 0) {
      const up = mem.readI32(n, N_UP);
      if (up === 0) return false;
      n -= up * NODE;
    }
    return true;
  }
  // What an instant of an animation is the first one of.
  tellMotion(place: Place, motion: Motion, time: number): void {
    const clock = motion.kind.style.clock, e = place.element;
    if (clock === undefined || e === undefined) return;
    ntuiWebMotionSample(time, clock.time, clock.delay, clock.times, 0, 0);
    const phase = ntuiWebMotionSampleOut[0] ?? 0, turn = ntuiWebMotionSampleOut[1] ?? 0, was = motion.turn;
    if (phase === NTUI_WEB_MOTION_PHASE_BEFORE) return;
    if (was < 0) this.events.push({ place, code: E_ANIMATION, name: clock.name, seconds: clock.delay < 0 ? -clock.delay / 1000 : 0 });
    if (phase === NTUI_WEB_MOTION_PHASE_AFTER) this.events.push({ place, code: E_ANIMATION_END, name: clock.name, seconds: clock.time * Math.max(0, clock.times) / 1000 });
    else if (was >= 0 && turn > was) this.events.push({ place, code: E_ITERATION, name: clock.name, seconds: clock.time * turn / 1000 });
    motion.turn = turn;
  }
  moveOn(place: Place, motion: Motion, time: number): void {
    const early = time < (motion.kind.style.clock?.delay ?? 0);
    if (early && motion.waits) return;
    motion.waits = early;
    if (this.repaint(place, motion, time)) return;
    const n = addressOf(place.node), style = motion.style, was = mem.readI32(n, N_STYLE), held = scratchMark(), before = scratchTake(STYLE);
    mem.copy(before, styleTable + was * STYLE, STYLE);
    keepLooksIn(motion.looks);
    this.book.styleAt(motion.kind, motion.parent, motion.matched, time, style);
    keepLooksIn(0);
    // Those of pictures come from it, and are written again with it.
    pictureStylesAgain(style);
    if (was !== style.id && style.pictures.every((known) => known.id !== was)) mem.writeI32(n, N_STYLE, samePicture(motion.kind.style, was, style));
    const moved = !sameLayout(before, styleOf(n));
    scratchReset(held);
    forgetInk(n, this.root);
    if (moved) this.relayout(n, [n]);
  }
  // An instant that changes no box: only the transform and the opacity are written.
  repaint(place: Place, motion: Motion, time: number): boolean {
    const n = addressOf(place.node), style = motion.style, shown = mem.readI32(n, N_STYLE);
    // A picture shows a copy of the style, with its size.
    if (shown !== style.id && !style.pictures.some((known) => known.id === shown)) return false;
    keepLooksIn(motion.looks);
    const done = this.book.repaintAt(time, style);
    keepLooksIn(0);
    if (!done) return false;
    if (shown !== style.id) mem.writeF32(styleTable + shown * STYLE, S_OPACITY, mem.readF32(styleTable + style.id * STYLE, S_OPACITY));
    forgetInk(n, this.root);
    return true;
  }
  // Where the element FROM[I] goes on in TO, -1 = nowhere. TWINS keeps what is known, as its parents are asked for each of theirs.
  twinIn(i: number, from: Place[], to: Place[], twins: number[]): number {
    const e = from[i]!.element;
    if (e === undefined) return -1;
    while (twins.length < from.length) twins.push(-2);
    if (twins[i]! > -2) return twins[i]!;
    let found = -1;
    if (e.id.length > 0) found = to.findIndex((p) => p.element !== undefined && p.element.id === e.id && p.element.tagName === e.tagName && p.element.key === e.key);
    else {
      // The nodes of a page that was made again are no longer there.
      if (!this.resizing) {
        const around = aroundOf(from, i), now = around < 0 ? -1 : this.twinIn(around, from, to, twins);
        if (around < 0) found = twinAmong(i, from, to, TOP, TOP);
        else if (now >= 0) found = twinAmong(i, from, to, from[around]!.node, to[now]!.node);
      }
      if (found < 0) found = twinAmong(i, from, to, ANYWHERE, ANYWHERE);
    }
    twins[i] = found;
    return found;
  }

  // Lays out what changed, brings the rows that are in view now, and lets nothing be scrolled past its end.
  layout(): void {
    this.layoutTouched();
    this.catchUp();
    this.settle();
  }
  settle(): void {
    this.waiting = false;
    this.settleRooms();
    if (!this.unsnapped) return;
    this.unsnapped = false;
    let moved = false;
    for (const place of this.places) {
      if (place.kind !== P_ELEMENT || place === this.grabbed) continue;
      const n = addressOf(place.node), x = snaps(n, N_X) ? snapPoint(n, N_X, place.x) : place.x, y = snaps(n, N_Y) ? snapPoint(n, N_Y, place.y) : place.y;
      if (x === place.x && y === place.y) continue;
      this.scrollTo(place, x, y);
      moved = true;
    }
    if (moved) this.settleRooms();
  }
  settleRooms(): void {
    for (let round = 0; round < 6; round++) {
      let again = false;
      for (const place of this.lists.slice()) if (!place.gone && place.rows !== undefined && this.settleRows(place, place.rows, round === 0 ? this.ahead : 0)) again = true;
      for (const place of this.scrolled) if (!place.gone && this.scrollTo(place, place.x, place.y)) again = true;
      if (!again) return;
      this.layoutTouched();
    }
  }
  // Moves the contents of a place, no further than they go. Returns whether it was not possible to move them that far.
  scrollTo(place: Place, x: number, y: number): boolean {
    const page = place.kind === P_PAGE, n = addressOf(place.node);
    place.x = !page ? withinRoom(n, N_X, x) : x <= 0 ? 0 : Math.min(x, pageRoom(this.root, N_X, this.width * PX));
    place.y = !page ? withinRoom(n, N_Y, y) : y <= 0 ? 0 : Math.min(y, pageRoom(this.root, N_Y, this.height * PX));
    if (page) setPageScroll(place.x, place.y); else setScroll(n, place.x, place.y, place.bars);
    if (this.scrolled.indexOf(place) < 0) this.scrolled.push(place);
    return place.x !== x || place.y !== y;
  }
  // Another page was at work: how far each box of this one is scrolled is said again.
  showScrolls(): void {
    clearScrolls();
    for (const place of this.scrolled) if (!place.gone) this.tellScroll(place);
  }
  tellScroll(place: Place): void { if (place.kind === P_PAGE) setPageScroll(place.x, place.y); else setScroll(addressOf(place.node), place.x, place.y, place.bars); }
  // The rows of a list, for what is in view now. Returns whether something has to be laid out.
  settleRows(place: Place, rows: ListRows, ahead: number): boolean {
    const first = addressOf(place.node), box = first - mem.readI32(first, N_UP) * NODE, bs = styleOf(box), width = mem.readI32(box, N_W);
    if (rows.content.rowKeys.length === 0 || width === AUTO) return false;
    if (rows.width !== width) { if (rows.width !== 0) forgetHeights(rows); rows.width = width; }
    rows.gap = (mem.readI32(bs, S_FLAGS) & (F_FLEX | F_COLUMN)) === (F_FLEX | F_COLUMN) ? resolveFixed(mem.readI32(bs, S_ROW_GAP)) / PX : 0;
    // From the start of the scroller to the first row.
    let from = resolveFixed(mem.readI32(bs, S_IT)), scroller = box;
    while (scroller !== this.root && (mem.readI32(styleOf(scroller), S_FLAGS) & F_PAN_Y) === 0) { from += mem.readI32(scroller, N_Y); scroller -= mem.readI32(scroller, N_UP) * NODE; }
    const holder = scroller === this.root ? this.places[0]! : this.placeOf(numberOfNode(scroller)), ss = styleOf(scroller);
    if (holder === undefined) return false;
    const edge = scroller === this.root ? 0 : resolveFixed(mem.readI32(ss, S_BT)), view = scroller === this.root ? this.height : (mem.readI32(scroller, N_H) - edge - resolveFixed(mem.readI32(ss, S_BB))) / PX;
    const top = (holder.y + edge - from) / PX, anchor = anchorAt(rows, top, view);
    this.measureRows(place, rows, first);
    const now = anchor === undefined ? top : anchored(rows, anchor), way = now - rows.top;
    if (Math.abs(now - top) > 0.0005) this.scrollTo(holder, holder.x, holder.y + Math.round((now - top) * PX));
    rows.top = now;
    const range = rowsFor(rows, now, view, way, ahead);
    if (range.more) this.waiting = true;
    if (range.start !== rows.start || range.end !== rows.end) {
      rows.start = range.start;
      rows.end = range.end;
      writeSpacers(rows);
      if (!this.passRows(place, rows)) { this.replace(place, place.source); return true; }
    } else if (!writeSpacers(rows)) return false;
    for (const at of [first, first + (place.count - 1) * NODE]) mem.writeI32(at, N_BITS, (mem.readI32(at, N_BITS) | B_STALE) & ~(B_SIZES | B_USED | B_LEARNED));
    this.touched.push(numberOfNode(box));
    return true;
  }
  // Takes out the rows that are no longer there and puts in those that come, and does not look into the others: what a frame of a scroll costs
  // is what changed in it. Returns false, with nothing done, when a row that stays may have to change: then all of them are gone through.
  passRows(place: Place, rows: ListRows): boolean {
    const { was, wasEnd, start, end } = rows, places = this.places;
    if (start >= wasEnd || end <= was || this.resizing || this.leaving.length > 0 || place.again || place.changed) return false;
    if (!rows.single || (!this.composer.plain && this.book.sheet.siblings)) return false;
    // The places that the first row that stays, the first one after them and what comes after the list begin at.
    const at = this.indexOf(place) + 1, stop = place.node + place.count;
    let row = was, first = at, last = -1, high = at;
    for (; high < places.length && places[high]!.node < stop; high++) {
      if (places[high]!.outer !== place) continue;
      if (row === start) first = high;
      if (row === end) last = high;
      row += 1;
    }
    if (row !== wasEnd) return false;
    const given = rows.given.slice(Math.max(0, start - was), end - was);
    if (last >= 0) this.takeRows(place, last, high, stop - 1);
    if (first > at) this.takeRows(place, at, first, places[first]!.node);
    rows.given = given;
    if (start < was) rows.given = this.putRows(place, rows, start, was, at, place.node + 1).concat(rows.given);
    if (end > wasEnd) {
      let next = at;
      while (next < this.places.length && this.places[next]!.node < place.node + place.count) next += 1;
      rows.given = rows.given.concat(this.putRows(place, rows, wasEnd, end, next, place.node + place.count - 1));
      if (!this.composer.plain) place.after = this.composer.last;
    }
    rows.was = start;
    rows.wasEnd = end;
    this.moved = true;
    this.composer.marked = true;
    return true;
  }
  // The rows with the places from LOW to HIGH go. The last one ends where the node END starts.
  takeRows(place: Place, low: number, high: number, end: number): void {
    const start = this.places[low]!.node, first = addressOf(start), count = end - start, parent = first - mem.readI32(first, N_UP) * NODE;
    for (let i = low; i < high; i++) this.drop(this.places[i]!);
    this.places.splice(low, high - low);
    releaseNodes(first, first + count * NODE);
    moveIn(start, count, numberOfNode(nodeEnd()), 0);
    this.shift(start, numberOfNode(parent), -count);
    place.count -= count;
    this.settleParents(parent, addressOf(start), -count, false);
  }
  // Writes the rows from FROM to TO before the node START, with their places from LOW on. Returns what gives them.
  putRows(place: Place, rows: ListRows, from: number, to: number, low: number, start: number): (UIComponentNode | undefined)[] {
    const first = addressOf(place.node), parent = first - mem.readI32(first, N_UP) * NODE, at = numberOfNode(nodeEnd()), given: (UIComponentNode | undefined)[] = [];
    const outer = this.outer, sources = this.composer.sources;
    let outside = false;
    this.fresh = [];
    this.outer = place;
    this.composer.sources = place.sources;
    this.composer.last = this.composer.plain || from === 0 ? undefined : { tagName: "", id: "", className: "", parent: place.above, siblingIndex: from - 1 };
    for (let i = from; i < to; i++) {
      const row = componentOf(rows.content.rowNode(i));
      given.push(row);
      if (row !== undefined && this.writeRow(row, rows.content.rowKeys[i] ?? "", nothing, nothing, parent, place)) outside = true;
      if (row === undefined || (this.composer.last?.siblingIndex ?? i) !== i) rows.single = false;
    }
    this.outer = outer;
    this.composer.sources = sources;
    this.written();
    const fresh = this.fresh, count = numberOfNode(nodeEnd()) - at;
    this.fresh = [];
    if (count === 0) return given;
    moveIn(start, 0, at, count);
    for (let c = addressOf(start); c < addressOf(start + count); c += mem.readI32(c, N_SPAN) * NODE) mem.writeI32(c, N_UP, (c - parent) / NODE);
    this.shift(start, numberOfNode(parent), count);
    place.count += count;
    for (const inner of fresh) inner.node += start - at;
    this.places.splice(low, 0, ...fresh);
    this.settleParents(parent, addressOf(start + count), count, outside);
    return given;
  }
  // The height of a row goes to where the next one starts.
  measureRows(place: Place, rows: ListRows, first: number): void {
    const last = first + (place.count - 1) * NODE, stop = place.node + place.count, places = this.places;
    let row = rows.start - 1, seen = -1, from = 0, end = 0;
    for (let i = this.indexOf(place) + 1; i < places.length && places[i]!.node < stop; i++) {
      const inner = places[i]!, next = addressOf(inner.node + inner.count);
      if (inner.outer !== place) continue;
      row += 1;
      for (let n = addressOf(inner.node); n < next; n += mem.readI32(n, N_SPAN) * NODE) {
        if ((mem.readI32(styleOf(n), S_FLAGS) & (F_NONE | F_ABSOLUTE | F_FIXED)) !== 0) continue;
        const y = mem.readI32(n, N_Y);
        if (seen !== row) {
          if (seen >= 0) measured(rows, seen, (y - from) / PX);
          seen = row;
          from = y;
        }
        end = y + mem.readI32(n, N_H);
      }
      if (seen !== row) measured(rows, row, 0);
    }
    if (seen < 0) return;
    const after = (mem.readI32(styleOf(last), S_FLAGS) & F_NONE) === 0;
    measured(rows, seen, after ? (mem.readI32(last, N_Y) - from) / PX : (end - from) / PX + (seen + 1 < rows.content.rowKeys.length ? rows.gap : 0));
  }
  layoutTouched(): void {
    this.laid += 1;
    this.unsnapped = anySnaps;
    forgetRooms();
    const width = this.width * PX, height = this.height * PX, touched = this.touched, numbers = this.numbered.length > 0 && this.composer.marked;
    if (this.moved) {
      forgetLastFragment();
      clearScrolls();
      this.lists = [];
      this.scrolled = [];
      this.sized = [];
      this.moving = [];
      for (const place of this.places) {
        if (isMoving(place)) this.moving.push(place);
        if (place.rows !== undefined) this.lists.push(place);
        if (isSized(place)) this.sized.push(place);
        if (place.x === 0 && place.y === 0) continue;
        this.scrolled.push(place);
        this.tellScroll(place);
      }
      this.moved = false;
    }
    if (numbers) numbering?.(this, touched);
    this.touched = [];
    if (touched.length <= FEW) { for (const node of touched) layoutChange(this.root, addressOf(node), width, height); return; }
    for (const node of touched) {
      for (let n = addressOf(node); ; n -= mem.readI32(n, N_UP) * NODE) {
        mem.writeI32(n, N_BITS, (mem.readI32(n, N_BITS) | B_STALE) & ~(B_SIZES | B_USED | B_LEARNED));
        if (n === this.root) break;
      }
    }
    layoutTree(this.root, width, height);
  }
}

const nothing: Place[] = [];
function isMoving(place: Place): boolean { return place.kind === P_ELEMENT && place.inside.style.until > 0; }
function isSized(place: Place): boolean { return place.element !== undefined && place.element.props.onLayout !== undefined; }
// It is in one of the lists that `layoutTouched` makes.
function isListed(place: Place): boolean { return place.rows !== undefined || place.x !== 0 || place.y !== 0 || place.bars !== 0 || isMoving(place) || isSized(place); }
function wordsOf(c: ComputedStyle): Words { return { turn: c.turn, shadow: c.shadow, filter: c.filter, backdrop: c.backdrop, origin: c.origin, fontSize: c.fontSize, axis: c.axis }; }
// An animation goes on in another style that has it too.
function sameAnimation(a: ComputedStyle, b: ComputedStyle): boolean { return a.clock !== undefined && b.clock !== undefined && a.clock.name === b.clock.name; }
function freeChanges(changes: Changes): void {
  for (const id of changes.own) freeStyle(id);
  freeLooks(changes.looks);
}
function freeMotion(motion: Motion): void {
  for (const known of motion.style.pictures) freeStyle(known.id);
  freeStyle(motion.style.id);
  freeStyle(motion.style.textStyle);
  freeStyle(motion.style.lineStyle);
  freeStyle(motion.style.lineHintStyle);
  freeLooks(motion.looks);
}
function hearsPointer(p: UIElement["props"]): boolean { return p.onPointerDown !== undefined || p.onPointerMove !== undefined || p.onPointerUp !== undefined || p.onPointerCancel !== undefined; }
function hearsMotion(e: UIElement): boolean {
  const p = e.props;
  return p.onTransitionRun !== undefined || p.onTransitionStart !== undefined || p.onTransitionEnd !== undefined || p.onTransitionCancel !== undefined
    || p.onAnimationStart !== undefined || p.onAnimationIteration !== undefined || p.onAnimationEnd !== undefined || p.onAnimationCancel !== undefined;
}
// How many places were looked at in search of a component that is there already, for the tests of cost.
export let candidatesSeen = 0;
// Goes up each time a place, of any tree, is marked to be written again: a tree that saw them all has none to look for.
let marks = 0;
export function writeAgain(place: Place): void { place.again = true; marks += 1; }
// How many places were asked whether they changed, for the tests.
export let placesLooked = 0;
// Below 2^53 when multiplied by 31.
const MARKS = 2147483647;
// A number for each different value, from 5 on. Those below are of the values that are only a few.
class Numbers {
  count = 5;
  texts = new Map<string, number>();
  amounts = new Map<number, number>();
  things = new Map<object, number>();
  // -1 for one without a number, unless it is to get one.
  of(value: unknown, write: boolean): number {
    if (value === undefined) return 0;
    if (value === null) return 1;
    if (typeof value === "boolean") return value ? 2 : 3;
    if (typeof value === "string") return this.numberIn(this.texts, value, write);
    if (typeof value === "number") return this.numberIn(this.amounts, value, write);
    if (typeof value === "object" || typeof value === "function") return this.numberIn(this.things, value, write);
    return 4;
  }
  numberIn<K>(among: Map<K, number>, key: K, write: boolean): number {
    const known = among.get(key);
    if (known !== undefined) return known;
    if (!write) return -1;
    this.count += 1;
    among.set(key, this.count);
    return this.count;
  }
  clear(): void { this.count = 5; this.texts.clear(); this.amounts.clear(); this.things.clear(); }
}
// Places of the pool that share something: the first with it, and after each the next one.
export class Chains<K> {
  first = new Map<K, number>();
  next: number[] = [];
  open(size: number): void { for (let i = 0; i < size; i++) this.next.push(-1); }
  add(key: K, at: number): void { this.next[at] = this.first.get(key) ?? -1; this.first.set(key, at); }
  clear(): void { this.first.clear(); this.next = []; }
}
type TreeMaker = (book: StyleBook, width: number, height: number) => Tree;
let treeMaker: TreeMaker | undefined = undefined;
// The pages are of another kind from now on.
export function makeTreesWith(maker: TreeMaker): void { treeMaker = maker; }
export function newTree(book: StyleBook, width: number, height: number): Tree { return treeMaker === undefined ? new Tree(book, width, height) : treeMaker(book, width, height); }
export function componentOf(node: UINode): UIComponentNode | undefined {
  return isComponentNode(node) ? node : undefined;
}
// The elements from the one after `before` to `last`, as other elements can ask for them.
function siblingsText(last: SelectorNode | undefined, before: SelectorNode | undefined): string {
  let out = "";
  for (let n = last; n !== undefined && n !== before; n = n.previousSibling) {
    out += n.tagName + "." + n.className + "#" + n.id;
    for (const { name, value } of n.attributes ?? []) out += "[" + name + "=" + value;
    out += "|";
  }
  return out;
}

// The last `count` nodes of the table, from the number `from` on, take the place of the `old` nodes from `start` on.
// One box in the flow of a parent that has boxes, and not lines.
function isOneBox(n: number, count: number, parent: number): boolean {
  return count > 0 && mem.readI32(n, N_SPAN) === count && (mem.readI32(styleOf(n), S_FLAGS) & (F_INLINE | F_NONE | F_ABSOLUTE | F_FIXED)) === 0
    && (mem.readI32(n, N_BITS) & B_ESCAPES) === 0 && (mem.readI32(styleOf(parent), S_FLAGS) & (F_INLINE | F_ATOMIC)) !== F_INLINE;
}
// What a parent read of a box and gave it. The box in its place, with the same style, takes it: `layoutChange` then sees whether the parent would read
// the same of it, and those beside it stay as they are.
const MEASURES = [N_STYLE, N_MIN, N_MAX, N_X, N_Y, N_W, N_H, N_BASE, N_LAST, N_CONTAINER, N_AUTO] as const, taken: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const READ = B_SIZES | B_USED | B_FORCED | B_THROUGH | B_PERCENT;
let readBits = 0;
function keepMeasures(n: number): void {
  for (let i = 0; i < MEASURES.length; i++) taken[i] = mem.readI32(n, MEASURES[i]!);
  readBits = mem.readI32(n, N_BITS) & READ;
}
function takeMeasures(n: number): boolean {
  if (mem.readI32(n, N_STYLE) !== taken[0]) return false;
  for (let i = 1; i < MEASURES.length; i++) mem.writeI32(n, MEASURES[i]!, taken[i]!);
  mem.writeI32(n, N_BITS, (mem.readI32(n, N_BITS) & ~READ) | B_STALE | readBits);
  return true;
}
function moveIn(start: number, old: number, from: number, count: number): void {
  moveRecords(nodeTable, NODE, start, old, from, count);
  moveRecords(nodeKinds, 4, start, old, from, count);
  undoNodes(nodeTable + (from + count - old) * NODE);
}
function moveRecords(table: number, bytes: number, start: number, old: number, from: number, count: number): void {
  const tail = from - start - old;
  if (count === old) { mem.copy(table + start * bytes, table + from * bytes, count * bytes); return; }
  const mark = scratchMark(), held = scratchTake((tail + count) * bytes);
  mem.copy(held, table + (start + old) * bytes, (tail + count) * bytes);
  mem.copy(table + start * bytes, held + tail * bytes, count * bytes);
  mem.copy(table + (start + count) * bytes, held, tail * bytes);
  scratchReset(mark);
}
