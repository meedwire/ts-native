// The <select>: which option it shows, its list and what is done with it, by pointer and by keys. The list is the first box of the <select>:
// shut, it has no height and only makes the <select> as wide as its widest option; open, it is over the page (`out-of-flow.ts`).
// The same list shows the suggestions of an <input list>: there it is the <datalist> itself, under the field that keeps the focus.
import "native:string";
import { attributeOn, attributeText, controlKind, fieldHandler, isListContent, type UIElement, type UISvgNode } from "@meedwire/ts-native-ui";
import { SELECT_STYLES, tagStyle, SELECTOR_STATE_OWN_DISABLED, type SelectorNode, SELECTOR_STATE_CHECKED, SELECTOR_STATE_DISABLED, SELECTOR_STATE_FILTERED, SELECTOR_STATE_FOCUS_VISIBLE, SELECTOR_STATE_HOVER, SELECTOR_STATE_OPEN } from "@meedwire/ts-native-ui-css";
import { mem } from "native:mem";
import { C_APPEARANCE, addDefaults, declarationEntries, type CascadeEntry, type CascadeValues } from "./cascade";
import { cased, madeElement, nodeEnd, nodeKinds, setChooser, type Composer } from "./compose";
import { BAR, partRules } from "./gauge";
import { edgedWidth, naturalHeight, prepare, settle, shrinkWidth } from "./layout";
import { anchorList, pagePosition } from "./out-of-flow";
import { addTop, nodeAt, panned } from "./paint";
import { forgetInk, kindOfNode } from "./restyle";
import { canEdit, POINTER_DOWN, POINTER_MOVE, setSelects, type Screen, type SelectLists } from "./screen";
import {
  NTUI_INPUT_KEY_DOWN, NTUI_INPUT_KEY_END, NTUI_INPUT_KEY_ENTER, NTUI_INPUT_KEY_ESCAPE, NTUI_INPUT_KEY_HOME, NTUI_INPUT_KEY_TAB, NTUI_INPUT_KEY_UP,
  ntuiInputGetValue, ntuiInputModelInsertText, ntuiInputSelectAll,
} from "../input/text-editing";
import { bareTextStyle, setDrawnLists, type StyleKind } from "./styles";
import { AUTO, B_ELEMENT, B_LENDS, B_TOP, F_FIXED, F_HOLDS_ABSOLUTE, F_HOLDS_FIXED, N_BITS, N_H, N_SPAN, N_TEXT, N_UP, N_W, N_X, N_Y, NODE, PX, S_FLAGS, nodeTable, styleOf } from "./tables";
import { measureText, textContent } from "./text";
import { P_ELEMENT, addressOf, type Place, type Tree } from "./tree";

// How long the letters typed are one word, as in Chrome.
const WORD_TIME = 1000;

// Only an app that has a <select> or a <datalist> takes this file.
// Asked for again it does nothing: a date field takes the place of what is set here (`dates.ts`), and stays.
let used = false;
export function useSelects(): void {
  if (used) return;
  used = true;
  setSelects((screen: Screen): SelectLists => new Selects(screen));
  setChooser(chooses);
  setDrawnLists(namedState, drawnOfList, boxOfList);
  if (!partRules.includes(selectRules)) partRules.push(selectRules);
  addDefaults(SELECT_STYLES);
}

// The arrow of a <select>.
const ARROW = "select-icon";
const ARROW_PICTURE: UISvgNode = { tag: "svg", names: ["viewBox"], values: ["0 0 80 44"], children: [{ tag: "path", names: ["d", "fill"], values: ["M0 6L6 0L40 32L74 0L80 6L40 44Z", "currentColor"], children: [] }] };
const MADE_LIST = madeElement("select-list");
// Words the browser says in a box of its own.
function caption(composer: Composer, kind: StyleKind, name: string, text: string, parent: number): void {
  const said = composer.book.kindFor(kind, BAR, name, "", "", 0), box = composer.newNode(said.style.id, parent, B_ELEMENT), words = composer.newNode(bareTextStyle(said.style), box, 0);
  mem.writeI32(nodeKinds, (box - nodeTable) / NODE * 4, said.at);
  composer.writeContent(words, text, said.style);
  composer.finish(words, false);
  composer.finish(box, false);
}
// A <select> shows the label of the option chosen, which `showChoice` writes, with an arrow; after it its list, shut until it is opened.
function choice(composer: Composer, e: UIElement, at: number, kind: StyleKind, above: SelectorNode | undefined): boolean {
  const own = composer.book.kindFor(kind, BAR, "select-list", "", "", 0), list = composer.newNode(own.style.id, at, B_ELEMENT);
  mem.writeI32(nodeKinds, (list - nodeTable) / NODE * 4, own.at);
  composer.listener(MADE_LIST, list);
  composer.last = undefined;
  const outside = composer.rows !== undefined && isListContent(e) ? composer.rows(e, list, own, above) : composer.all(e.children, e.props.children, "select", list, own, above);
  composer.finish(list, outside);
  const inner = composer.book.kindFor(kind, BAR, "select-inner", "", "", 0), box = composer.newNode(inner.style.id, at, B_ELEMENT);
  mem.writeI32(nodeKinds, (box - nodeTable) / NODE * 4, inner.at);
  const label = composer.newNode(bareTextStyle(inner.style), box, 0);
  composer.writeContent(label, " ", inner.style);
  composer.finish(label, false);
  composer.bar(inner, ARROW, box, ARROW_PICTURE);
  composer.finish(box, false);
  return outside;
}
// A `Chooser` of `compose.ts`.
export function chooses(composer: Composer, e: UIElement, at: number, kind: StyleKind, above: SelectorNode | undefined): number {
  const tag = e.tagName;
  if (tag === "select") return choice(composer, e, at, kind, above) ? 1 : 0;
  if (tag !== "option" && tag !== "optgroup") return -1;
  const label = attributeText(e, "label"), only = e.children.length === 1 ? e.children[0]! : undefined;
  if (tag === "optgroup") {
    caption(composer, kind, "select-group", label, at);
    if (typeof only !== "string") return -1;
    composer.text(only, at, kind.style);
    return 0;
  }
  // A suggestion of a <datalist> shows its value and, under it, what else it is called.
  const value = attributeText(e, "value");
  if (kind.node.parent?.tagName === "datalist" && value.length > 0) {
    const also = label || (typeof only === "string" ? only : "");
    composer.text(value, at, kind.style);
    if (also.length > 0 && also !== value) caption(composer, kind, "select-hint", also, at);
    return 0;
  }
  if (label.length === 0) return e.children.length === 0 ? 0 : -1;
  // After what a rule made before it.
  if (kind.style.flex || kind.style.outside || composer.book.makesFor(kind) !== 0 || nodeEnd() !== at + NODE) composer.text(label, at, kind.style); else composer.writeContent(at, label, kind.style);
  return 0;
}
// The parts of a <select> look by the <select>: its list open or shut, and plain with `appearance: none`.
function selectRules(name: string, select: SelectorNode, said: CascadeValues): CascadeEntry[] | undefined {
  if (!name.startsWith("select-")) return undefined;
  const look = said.get(C_APPEARANCE), open = (name === "select-list" || name === "select-group") && ((select.stateBits ?? 0) & SELECTOR_STATE_OPEN) !== 0;
  const plain = look !== undefined && look.kind === "keyword" && look.value === "none";
  return declarationEntries(tagStyle(open ? name + "-open" : plain ? name + "-plain" : name));
}
// What the sheet of the browser calls these in the states that change how it draws them.
function namedState(name: string, state: number): string {
  if (name === "datalist") return (state & SELECTOR_STATE_OPEN) !== 0 ? "datalist-open" : name;
  if (name === "option") return (state & SELECTOR_STATE_FILTERED) !== 0 ? "option-gone" : (state & SELECTOR_STATE_HOVER) !== 0 ? "option-lit" : (state & SELECTOR_STATE_DISABLED) !== 0 ? "option-off" : name;
  if (name === "select") return (state & SELECTOR_STATE_DISABLED) !== 0 ? "select-off" : name;
  return name;
}
function drawnOfList(tag: string, bits: number): number {
  if (tag === "select") return bits & (SELECTOR_STATE_OPEN | SELECTOR_STATE_DISABLED | SELECTOR_STATE_FOCUS_VISIBLE);
  if (tag === "option") return bits & (SELECTOR_STATE_HOVER | SELECTOR_STATE_DISABLED | SELECTOR_STATE_FILTERED);
  return tag === "datalist" ? bits & SELECTOR_STATE_OPEN : -1;
}
function boxOfList(tag: string, state: number): number {
  if (tag === "option" && (state & SELECTOR_STATE_FILTERED) !== 0) return 1;
  return tag === "datalist" && (state & SELECTOR_STATE_OPEN) !== 0 ? 2 : 0;
}

// The open list goes by the box of its <select> or field as it is on screen: under it, or over it when there is more room there, never
// narrower than it nor outside the window. All in the coordinates of the page without any scrolling.
let atLeft = 0, atTop = 0, atWide = 0, atHigh = 0, seenLeft = 0, seenTop = 0, seenWide = 0, seenHigh = 0;
function placeList(root: number, n: number, s: number): void {
  const parent = n - mem.readI32(n, N_UP) * NODE, holds = (mem.readI32(s, S_FLAGS) & F_FIXED) !== 0 ? F_HOLDS_FIXED : F_HOLDS_ABSOLUTE;
  const modal = (mem.readI32(n, N_BITS) & B_TOP) !== 0;
  let x = 0, y = 0, c = parent;
  while (c !== root && (modal || (mem.readI32(styleOf(c), S_FLAGS) & holds) === 0)) {
    x += mem.readI32(c, N_X);
    y += mem.readI32(c, N_Y);
    c -= mem.readI32(c, N_UP) * NODE;
  }
  const wasX = mem.readI32(n, N_X), wasY = mem.readI32(n, N_Y), wasW = mem.readI32(n, N_W), wasH = mem.readI32(n, N_H);
  prepare(n, s, seenWide);
  let w = shrinkWidth(n, seenWide);
  if (w < atWide) w = atWide;
  if (w > seenWide) w = seenWide;
  w = edgedWidth(n, s, w, seenWide, seenWide);
  const natural = naturalHeight(n, w), below = seenTop + seenHigh - atTop - atHigh, above = atTop - seenTop, down = natural <= below || below >= above, room = down ? below : above;
  const h = settle(n, w, natural <= room ? AUTO : room > 0 ? room : 0);
  const most = seenLeft + seenWide - w, left = atLeft > most ? most : atLeft;
  mem.writeI32(n, N_X, (left < seenLeft ? seenLeft : left) - x);
  mem.writeI32(n, N_Y, (down ? atTop + atHigh : atTop - h) - y);
  if (mem.readI32(n, N_X) !== wasX || mem.readI32(n, N_Y) !== wasY || mem.readI32(n, N_W) !== wasW || mem.readI32(n, N_H) !== wasH) forgetInk(parent, root);
}
// What a <select> shows: the label of its option, in the text of the box after its list.
function showChoice(tree: Tree, place: Place, label: string): boolean {
  const list = addressOf(place.node) + NODE, inner = list + mem.readI32(list, N_SPAN) * NODE, own = kindOfNode(inner).style, at = inner + NODE, t = mem.readI32(at, N_TEXT), text = label.length === 0 ? " " : cased(label, own.letterCase);
  if (textContent[t] === text) return false;
  measureText(t, text, own.face, own.white);
  tree.touched.push((at - nodeTable) / NODE);
  return true;
}

export class Selects implements SelectLists {
  screen: Screen;
  open: Place | undefined = undefined;
  // The list of the open one, 0 without one.
  list = 0;
  // The <datalist> open under a field, which is then the open one.
  private box: Place | undefined = undefined;
  private lit: Place | undefined = undefined;
  // A press that only shut the list is nothing to the page.
  private swallowed = -1;
  private word = "";
  private wordAt = 0;
  // Every <select> of the page, and those that may say another thing now.
  private all: Place[] = [];
  private stale: Place[] = [];
  constructor(screen: Screen) { this.screen = screen; }
  // Whether a node is in the open list.
  holds(node: number): boolean {
    if (this.list === 0 || node === 0) return false;
    const at = addressOf(node);
    return at >= this.list && at < this.list + mem.readI32(this.list, N_SPAN) * NODE;
  }

  met(place: Place): void { if (place.element!.tagName === "select") { this.all.push(place); this.stale.push(place); } }
  // What was written again: only the <select> it is in, or that is in it, is looked at.
  rewritten(at: number, nodes: number): void {
    let kept = 0;
    for (const one of this.all) {
      if (one.gone || one.element === undefined) continue;
      this.all[kept] = one;
      kept += 1;
      if (one.node < at + nodes && at < one.node + mem.readI32(addressOf(one.node), N_SPAN) && !this.stale.includes(one)) this.stale.push(one);
    }
    this.all.length = kept;
  }

  // After the page changed.
  sync(): void {
    if (!this.synced()) return;
    this.screen.tree.layout();
    this.screen.dirty = true;
  }
  // What each <select> shows, and the open list where its <select> is now. Returns whether it takes a layout.
  private synced(): boolean {
    const { tree } = this.screen;
    let changed = false;
    for (const place of this.stale) {
      if (place.gone || place.element === undefined) continue;
      const options = optionsOf(tree, place), at = chosenOf(place, options);
      for (let i = 0; i < options.length; i++) if (tree.setState(options[i]!, i === at ? SELECTOR_STATE_CHECKED : 0, i === at ? 0 : SELECTOR_STATE_CHECKED)) changed = true;
      if (showChoice(tree, place, at < 0 ? "" : labelOf(options[at]!))) changed = true;
    }
    this.stale.length = 0;
    if (this.open === undefined) return changed;
    if (this.box !== undefined) {
      // The suggestions may be other ones now.
      if (this.open.gone || !this.screen.modals.admits(this.open) || !this.narrow(this.open)) { this.close(); return true; }
    }
    // One that was written again stays open.
    else if (this.open.gone) this.open = this.all.find((one) => !one.gone && one.checked === true);
    if (this.open === undefined || !this.screen.modals.admits(this.open)) { this.close(); return true; }
    this.over(this.open);
    return true;
  }
  follow(from: Place, to: Place): void {
    if (this.open === from) this.open = to;
    if (this.lit === from) this.lit = to;
    if (this.box === from) this.box = to;
  }

  // Opens the suggestions of an <input list>, narrowed by what is written in it, or shuts them with none to show.
  suggest(field: Place): boolean {
    if (field.element!.tagName !== "input") return false;
    if (this.open !== undefined && this.open !== field) this.close();
    if (isOff(field) || attributeOn(field.element!, "readOnly") || !this.narrow(field)) { if (this.open === field) this.close(); return false; }
    this.open = field;
    this.over(field);
    this.screen.tree.layout();
    this.reveal();
    this.screen.changed();
    return true;
  }
  // The field with the focus was written in: it may be another place than before, the app having heard of it.
  wrote(before: string): void {
    const field = this.screen.focus;
    if (field !== undefined && field.element?.tagName === "input" && ntuiInputGetValue(field.field) !== before) this.suggest(field);
  }
  // Leaves of the <datalist> of a field only what has what is written; false with nothing left or no <datalist>.
  private narrow(field: Place): boolean {
    const { tree } = this.screen, box = datalistOf(tree, field);
    if (box === undefined) return false;
    // The <datalist> may have been written again.
    if (this.box !== undefined && this.box !== box) this.hide(this.box, 0);
    if (this.lit !== undefined && this.lit.gone) this.lit = undefined;
    this.box = box;
    tree.setState(box, SELECTOR_STATE_OPEN, 0);
    const written = ntuiInputGetValue(field.field).toLowerCase();
    let some = false;
    for (const option of optionsOf(tree, box)) {
      // As HTML has it, one that is off or has no value suggests nothing.
      const value = valueOf(option).toLowerCase(), match = !isOff(option) && value.length > 0 && (value.includes(written) || labelOf(option).toLowerCase().includes(written));
      tree.setState(option, match ? 0 : SELECTOR_STATE_FILTERED, match ? SELECTOR_STATE_FILTERED : 0);
      if (!match && this.lit === option) this.light(undefined);
      if (match) some = true;
    }
    return some;
  }

  toggle(place: Place): void { if (this.open === place) this.close(); else this.show(place); }
  show(place: Place): void {
    if (isOff(place)) return;
    this.close();
    const { screen } = this, { tree } = screen;
    this.open = place;
    place.checked = true;
    tree.setState(place, SELECTOR_STATE_OPEN, 0);
    this.over(place);
    const options = optionsOf(tree, place), at = chosenOf(place, options);
    this.word = "";
    this.light(at >= 0 ? options[at] : undefined);
    tree.layout();
    this.reveal();
    screen.changed();
  }
  close(): void {
    const place = this.open, box = this.box, owner = box ?? place;
    if (owner === undefined) return;
    const { screen } = this, { tree } = screen;
    this.light(undefined);
    this.open = this.box = undefined;
    this.list = 0;
    anchorList(0);
    if (!owner.gone) {
      this.hide(owner, box === undefined ? NODE : 0);
      if (box === undefined) owner.checked = undefined;
    }
    tree.layout();
    screen.changed();
  }
  // Takes the list of `owner` off the page: it is that far from it.
  private hide(owner: Place, far: number): void {
    if (owner.gone) return;
    const list = addressOf(owner.node) + far;
    mem.writeI32(list, N_BITS, mem.readI32(list, N_BITS) & ~(B_TOP | B_LENDS));
    this.screen.tree.setState(owner, 0, SELECTOR_STATE_OPEN);
  }
  // Puts the list of `place` over the page, by where `place` is on screen.
  protected over(place: Place): void {
    const { screen } = this, page = screen.tree.places[0]!, n = addressOf(place.node), box = this.box, list = box === undefined ? n + NODE : addressOf(box.node);
    // The list of a <select> makes it as wide as its widest option; suggestions change nothing where they are.
    mem.writeI32(list, N_BITS, mem.readI32(list, N_BITS) | B_TOP | (box === undefined ? B_LENDS : 0));
    this.list = list;
    anchorList(list, placeList);
    atLeft = pagePosition(screen.root, n, N_X) - screen.scrolledAcross(place) + page.x;
    atTop = pagePosition(screen.root, n, N_Y) - screen.scrolledDown(place) + page.y;
    atWide = mem.readI32(n, N_W);
    atHigh = mem.readI32(n, N_H);
    seenLeft = page.x;
    seenTop = page.y + panned;
    seenWide = screen.width * PX;
    seenHigh = screen.height * PX;
  }
  // The open list is over the page.
  paint(): void { if (this.list !== 0) addTop(this.list); }
  // The node of the open list at a point, or -1 where the list does not answer: the suggestions of a field leave the rest as it is.
  at(x: number, y: number): number {
    if (this.list === 0) return -1;
    const { screen } = this, inside = nodeAt(screen.root, Math.floor(x * PX), Math.floor(y * PX), screen.scale, this.list);
    if (inside === 0 && this.box !== undefined) return -1;
    screen.modals.beside = false;
    return inside;
  }
  // A wheel leaves the list of a <select> where it is, and shuts the suggestions of a field. Returns whether it goes no further.
  wheel(x: number, y: number): boolean {
    if (this.list === 0 || this.holds(this.screen.at(x, y))) return false;
    if (this.box === undefined) return true;
    this.close();
    return false;
  }
  // A click in a field with suggestions shows them.
  clicked(node: number): void {
    const focus = this.screen.focus;
    if (focus !== undefined && this.screen.holderOf(node) === focus) this.suggest(focus);
  }
  focused(place: Place | undefined): void { if (this.open !== undefined && this.open !== place) this.close(); }
  // The arrows open a <select>. Those of a number step it; in another field with suggestions they open them.
  arrows(field: Place, code: number): boolean {
    if (code !== NTUI_INPUT_KEY_UP && code !== NTUI_INPUT_KEY_DOWN) return false;
    if (field.element!.tagName === "select") { this.show(field); return true; }
    return attributeText(field.element!, "type") !== "number" && this.suggest(field);
  }

  // A pointer while a list is open. Returns whether it goes no further.
  takes(what: number, id: number, x: number, y: number, mouse: boolean): boolean {
    const pressed = what === POINTER_DOWN, moved = what === POINTER_MOVE;
    if (this.swallowed === id && !pressed) { if (!moved) this.swallowed = -1; return true; }
    if (this.list === 0) return false;
    if (pressed) {
      const node = this.screen.at(x, y);
      // A press beside the suggestions, and not on their field, shuts them and is still a press.
      if (this.box !== undefined) {
        const field = this.open!;
        if (!this.holds(node) && (node < field.node || node >= field.node + mem.readI32(addressOf(field.node), N_SPAN))) this.close();
      } else if (node === 0) {
        this.swallowed = id;
        this.close();
        return true;
      }
    }
    if (mouse && !pressed) {
      const over = this.optionAt(this.screen.at(x, y));
      if (over !== undefined && over !== this.lit && !isOff(over)) { this.light(over); this.screen.tree.layout(); this.screen.changed(); }
    }
    return false;
  }
  // A click. Returns whether it was in the open list, which answers all of its own.
  pick(node: number): boolean {
    if (!this.holds(node)) return false;
    const option = this.optionAt(node);
    if (option !== undefined && !isOff(option)) this.take(option);
    return true;
  }
  // A key while a list is open. Returns whether it was for the list.
  key(code: number): boolean {
    const place = this.open, box = this.box;
    if (this.list === 0 || place === undefined) return false;
    if (code === NTUI_INPUT_KEY_ESCAPE) { this.close(); this.screen.settle(); return true; }
    if (code === NTUI_INPUT_KEY_ENTER || code === NTUI_INPUT_KEY_TAB) {
      const lit = this.lit !== undefined && !this.lit.gone ? this.lit : undefined;
      // Tab leaves a field as it is written; Enter with no suggestion lit is for the field.
      if (lit !== undefined && (box === undefined || code === NTUI_INPUT_KEY_ENTER)) this.take(lit); else this.close();
      return code === NTUI_INPUT_KEY_ENTER && (box === undefined || lit !== undefined);
    }
    if (code === NTUI_INPUT_KEY_UP || code === NTUI_INPUT_KEY_DOWN || code === NTUI_INPUT_KEY_HOME || code === NTUI_INPUT_KEY_END) {
      // The ends of a line are of the field.
      if (box !== undefined && (code === NTUI_INPUT_KEY_HOME || code === NTUI_INPUT_KEY_END)) return false;
      const options = optionsOf(this.screen.tree, box ?? place).filter((one) => !isOff(one) && !isGone(one));
      if (options.length === 0) return true;
      const at = this.lit === undefined ? -1 : options.indexOf(this.lit), last = options.length - 1;
      this.move(options[code === NTUI_INPUT_KEY_HOME ? 0 : code === NTUI_INPUT_KEY_END ? last : code === NTUI_INPUT_KEY_UP ? (at < 0 && box !== undefined ? last : Math.max(at - 1, 0)) : Math.min(at + 1, last)]!);
    }
    return box === undefined;
  }
  // Text typed with a list open, or on a shut <select> with the focus: it goes to the option that starts with it. A space on a shut one is
  // left to who presses controls, which opens it.
  typed(text: string): boolean {
    if (this.box !== undefined) return false;
    const { screen } = this, focus = screen.focus, place = this.open ?? (focus !== undefined && focus.element?.tagName === "select" ? focus : undefined);
    if (place === undefined || isOff(place)) return false;
    if (screen.now - this.wordAt > WORD_TIME) this.word = "";
    if (text === " " && this.word === "") {
      if (this.open === undefined) return false;
      this.key(NTUI_INPUT_KEY_ENTER);
      return true;
    }
    this.wordAt = screen.now;
    this.word += text.toLowerCase();
    const options = optionsOf(screen.tree, place), current = this.open === undefined ? chosenOf(place, options) : this.lit === undefined ? -1 : options.indexOf(this.lit);
    // The same letter again goes on to the next that starts with it.
    let same = true;
    for (let i = 1; i < this.word.length; i++) if (this.word.charCodeAt(i) !== this.word.charCodeAt(0)) same = false;
    const wanted = same ? this.word.slice(0, 1) : this.word, from = same ? current + 1 : Math.max(current, 0);
    for (let i = 0; i < options.length; i++) {
      const option = options[(from + i) % options.length]!;
      if (isOff(option) || !labelOf(option).toLowerCase().startsWith(wanted)) continue;
      if (this.open === undefined) this.choose(place, option); else this.move(option);
      break;
    }
    return true;
  }

  private move(option: Place): void {
    this.light(option);
    this.screen.tree.layout();
    this.reveal();
    this.screen.changed();
  }
  private light(option: Place | undefined): void {
    const { tree } = this.screen;
    if (this.lit !== undefined && !this.lit.gone) tree.setState(this.lit, 0, SELECTOR_STATE_HOVER);
    this.lit = option;
    if (option !== undefined) tree.setState(option, SELECTOR_STATE_HOVER, 0);
  }
  // Scrolls the list until the option lit is in view.
  private reveal(): void {
    const { tree } = this.screen, option = this.lit, place = this.open;
    if (option === undefined || option.gone || place === undefined) return;
    const scroller = this.box ?? tree.placeOf(place.node + 1);
    if (scroller === undefined) return;
    let y = 0;
    // Up to the list, and never past it: one that is not in it would go up for ever.
    for (let c = addressOf(option.node); c > this.list; c -= mem.readI32(c, N_UP) * NODE) y += mem.readI32(c, N_Y);
    const high = mem.readI32(addressOf(option.node), N_H), view = mem.readI32(this.list, N_H);
    if (y < scroller.y) tree.scrollTo(scroller, 0, y);
    else if (y + high > scroller.y + view) tree.scrollTo(scroller, 0, y + high - view);
    else return;
    tree.layout();
  }
  private optionAt(node: number): Place | undefined {
    if (this.open === undefined || node === 0) return undefined;
    for (const option of optionsOf(this.screen.tree, this.box ?? this.open)) if (node >= option.node && node < option.node + mem.readI32(addressOf(option.node), N_SPAN)) return option;
    return undefined;
  }
  // The person chose an option of the open list.
  private take(option: Place): void {
    const place = this.open!, suggested = this.box !== undefined, value = valueOf(option);
    this.close();
    if (suggested) this.suggested(place, value); else this.choose(place, option);
  }
  // The person took a suggestion: the field says so, as when it is written in.
  private suggested(field: Place, value: string): void {
    const { screen } = this;
    if (field !== screen.focus || !canEdit(field)) return;
    const before = ntuiInputGetValue(field.field);
    ntuiInputSelectAll();
    ntuiInputModelInsertText(value);
    screen.edited(before);
    screen.change(screen.focus ?? field);
    screen.settle();
  }
  // The app hears of another option, and the <select> shows what the app says when it is the app that holds the value.
  private choose(place: Place, option: Place): void {
    const e = place.element!, options = optionsOf(this.screen.tree, place), at = chosenOf(place, options);
    if (at >= 0 && options[at] === option) { this.screen.settle(); return; }
    const value = valueOf(option), input = fieldHandler(e, "onInput"), change = fieldHandler(e, "onChange");
    if (!holdsValue(e)) place.field = "=" + value;
    this.stale.push(place);
    if (input !== undefined) this.screen.tellApp(() => input({ type: "input", value, x: 0, y: 0, target: e, currentTarget: e }));
    if (change !== undefined) this.screen.tellApp(() => change({ type: "change", value, x: 0, y: 0, target: e, currentTarget: e }));
    this.screen.settle();
  }
}

// How many places were looked at in search of the options of one, for the tests of cost.
export let optionsLooked = 0;
// The <option> elements in a <select>, in order: places go by node.
function optionsOf(tree: Tree, select: Place): Place[] {
  const places = tree.places, end = select.node + mem.readI32(addressOf(select.node), N_SPAN), out: Place[] = [];
  let low = 0, high = places.length;
  while (low < high) { const middle = (low + high) >> 1; if (places[middle]!.node <= select.node) low = middle + 1; else high = middle; }
  for (let i = low; i < places.length && places[i]!.node < end; i++) {
    const place = places[i]!;
    optionsLooked += 1;
    if (place.kind === P_ELEMENT && place.element?.tagName === "option") out.push(place);
  }
  return out;
}
// By the app, by the person, by `defaultValue`, by `selected`, or the first one that can be; -1 is none.
function chosenOf(select: Place, options: Place[]): number {
  const e = select.element!;
  if (holdsValue(e)) return byValue(options, attributeText(e, "value"));
  if (select.field.length > 0) { const at = byValue(options, select.field.slice(1)); if (at >= 0) return at; }
  if (e.props.defaultValue !== undefined && e.props.defaultValue !== null) { const at = byValue(options, attributeText(e, "defaultValue")); if (at >= 0) return at; }
  for (let i = options.length - 1; i >= 0; i--) if (attributeOn(options[i]!.element!, "selected")) return i;
  for (let i = 0; i < options.length; i++) if (!isOff(options[i]!)) return i;
  // In a <fieldset> or a <select> that is off they are all off, and the first that is not off itself still shows.
  if (isOff(select)) for (let i = 0; i < options.length; i++) if (!offItself(options[i]!)) return i;
  return -1;
}
function byValue(options: Place[], value: string): number {
  for (let i = 0; i < options.length; i++) if (valueOf(options[i]!) === value) return i;
  return -1;
}
function holdsValue(e: UIElement): boolean { return e.props.value !== undefined && e.props.value !== null; }
// The <datalist> that the `list` of a text field names, or none.
function datalistOf(tree: Tree, field: Place): Place | undefined {
  const e = field.element!, id = e.tagName === "input" && controlKind(e) === 0 ? attributeText(e, "list") : "";
  if (id.length === 0) return undefined;
  for (const place of tree.places) if (place.kind === P_ELEMENT && !place.gone && place.element?.tagName === "datalist" && place.element.id === id) return place;
  return undefined;
}
function isGone(place: Place): boolean { return ((place.inside.node.stateBits ?? 0) & SELECTOR_STATE_FILTERED) !== 0; }
// Off by what is written on it or on its <optgroup>, and not by the <select> or the <fieldset> around.
function offItself(option: Place): boolean {
  for (let node: SelectorNode | undefined = option.inside.node; node !== undefined && node.tagName !== "select"; node = node.parent) if (((node.stateBits ?? 0) & SELECTOR_STATE_OWN_DISABLED) !== 0) return true;
  return false;
}
function isOff(place: Place): boolean { return ((place.inside.node.stateBits ?? 0) & SELECTOR_STATE_DISABLED) !== 0; }
// The text an option shows: its `label`, or what is written in it.
function labelOf(option: Place): string {
  const n = addressOf(option.node), end = n + mem.readI32(n, N_SPAN) * NODE;
  let out = "";
  for (let c = n; c < end; c += NODE) { const t = mem.readI32(c, N_TEXT); if (t !== 0) out += textContent[t]!; }
  return out;
}
function valueOf(option: Place): string {
  const e = option.element!;
  return e.props.value !== undefined && e.props.value !== null ? attributeText(e, "value") : labelOf(option);
}
