// A window with a page in it, for any host: takes what the person does and the time, tells the app, and says what to draw.
import "native:string";
import { console } from "native:console";
import { mem } from "native:mem";
import {
  SELECTOR_STATE_ACTIVE, SELECTOR_STATE_CHECKED, SELECTOR_STATE_DISABLED, SELECTOR_STATE_FOCUS, SELECTOR_STATE_FOCUS_VISIBLE, SELECTOR_STATE_FOCUS_WITHIN, SELECTOR_STATE_HOVER, SELECTOR_STATE_OPEN, SELECTOR_STATE_TAKES_FOCUS, type Stylesheet,
} from "@meedwire/ts-native-ui-css";
import {
  attributeOn, attributeText, checkedHandler, controlKind, fieldEvent, fieldHandler, isKeyHeard, runReactiveTransaction, takeFocusWanted, takeScrollWishes, tellError, tellKey, type UICheckedTarget, type UIElement, type UIErrorPlace, type UIEventHandler, type UIFieldEventHandler, type UINode, type UIPointerEvent, type UIProps,
} from "@meedwire/ts-native-ui";
import {
  ntuiInputAnchor, ntuiInputBreakUndoGroup, ntuiInputCaret, ntuiInputCaretOn, ntuiInputClearMarkedText, ntuiInputBlinkTick, ntuiInputDisplayCaret, ntuiInputDisplayText, ntuiInputGetValue, ntuiInputHasMarkedText, ntuiInputHasValue, ntuiInputCount, ntuiInputMarkedAt,
  ntuiInputModelForget, ntuiInputModelBlur, ntuiInputModelCutSelection, ntuiInputModelFocus, ntuiInputModelHandleKey, ntuiInputModelInsertText, ntuiInputModelRedo, ntuiInputModelSetValue, ntuiInputModelUndo, ntuiInputSelectAll,
  ntuiInputSelectedText, ntuiInputSelectionEnd, ntuiInputSelectionStart, ntuiInputSelectWordAt, ntuiInputSetCaret, ntuiInputSetMarkedText, ntuiInputSetRange,
  NTUI_INPUT_KEY_DOWN, NTUI_INPUT_KEY_UP,
} from "../input/text-editing.ts";
import { isMadeName, loadSheet } from "./cascade";
import { isHead, numberIn } from "./gauge";
import { checkedOf, fieldShows, fieldValue, isControlled, isLink, looksFull, openOf } from "./compose";
import { across, closest, linesOf, paragraphsOf, wide, type Line } from "./field-lines";
import { SLOWEST, Speed, throwLength, throwPart, throwTime } from "./momentum";
import {
  addEditing, intoThumb, nodeAt, paintPage, panned, scrollOfThumb, setMouseBar, setPan, setScroll, startEditing, thumbLong, touchedAcross, touchedAlong, touchedBar, touchedSeen, touchedX,
  addTop, startTops,
} from "./paint";
import { pagePosition } from "./out-of-flow";
import { PageScrolls, mainPlace, movesApart, scrollsApart } from "./page-scroll";
import { BLOCKS_X, BLOCKS_Y, Pointers, SLOP, touchBlocked } from "./pointers";
import { scrollRoom, pageRoom, snapPoint, snaps, startsAtEnd, withinRoom } from "./scroll";
import { pictures } from "./pictures";
import { Modals } from "./modals";
import { StyleBook, anyTouchAction } from "./styles";
import { E_ANIMATION, E_END, E_ITERATION, E_RUN, E_START } from "./transitions";
import { F_NONE, F_PAN_X, F_PAN_Y, HAS_KEEPS_X, HAS_KEEPS_Y, N_H, N_SPAN, N_UP, N_W, N_X, N_Y, NODE, PX, S_FILL, S_FLAGS, S_IB, S_IL, S_IR, S_IT, keptScroll, resolveFixed, styleOf } from "./tables";
import { TEXT, T_LETTERS, T_WIDTH, measureText, newText, textLength, textTable } from "./text";
import { type Choices, P_ELEMENT, P_PAGE, Tree, addressOf, newTree, type Place } from "./tree";

// What a pointer does, and the keys, by the numbers of `text-editing.ts`.
export const POINTER_DOWN = 0, POINTER_MOVE = 1, POINTER_UP = 2, POINTER_CANCEL = 3;
export const KEY_BACKSPACE = 1, KEY_DELETE = 2, KEY_ENTER = 7, KEY_TAB = 8, KEY_ESCAPE = 9, KEY_UP = NTUI_INPUT_KEY_UP, KEY_DOWN = NTUI_INPUT_KEY_DOWN, MOD_SHIFT = 1, MOD_CTRL = 2, MOD_ALT = 4, MOD_META = 8;
// The keys that the model of the text knows too.
const KEY_LEFT = 3, KEY_RIGHT = 4;
export const KEY_HOME = 5, KEY_END = 6;
// From here on the code is a character: a letter pressed with a modifier, which writes nothing.
const FIRST_CHARACTER = 32;
// By the code, the names of the web.
const KEY_NAMES = ["", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", "Tab", "Escape", "", "ArrowUp", "ArrowDown"];

function overWhite(color: number): number {
  const a = color >>> 24, left = 255 - a, part = (at: number): number => Math.round((((color >> at) & 255) * a + 255 * left) / 255) << at;
  return (255 << 24) | part(16) | part(8) | part(0);
}

// How long, in ms, a finger is held before what is below looks pressed, when it could still be the start of a scroll, and how long a
// short touch shows.
const PRESS_AFTER = 80, PRESS_SHOWS = 64, BLINK = 500, TWICE = 300, SAME_SPOT = 4;
// How long a wheel is still before its scroll goes to where it comes to rest, how long that takes, and an instant that already came.
const QUIET = 120, GLIDE = 250, NOW = -1;
const NEVER = Infinity;
// How long, in ms, the scroll bars show after the last move, and how long they take to go away.
const BARS_STAY = 600, BARS_FADE = 300;

// The style books of the pages of an app with more than one window: `seats.ts` keeps them.
export type BookShelf = (sheet: Stylesheet, width: number, height: number, dark: boolean) => StyleBook | undefined;
let bookShelf: BookShelf | undefined = undefined;
/** Returns the one before. */
export function shareBooks(shelf: BookShelf | undefined): BookShelf | undefined { const before = bookShelf; bookShelf = shelf; return before; }
// The list of a <select> and of an <input list>, in the apps that have one (`select.ts`, `useSelects`).
export interface SelectLists extends Choices {
  readonly open: Place | undefined; readonly list: number;
  follow(from: Place, to: Place): void; sync(): void; paint(): void; focused(place: Place | undefined): void;
  toggle(place: Place): void; clicked(node: number): void; arrows(field: Place, code: number): boolean; wrote(before: string): void;
  // AT is -1 where the open list does not answer.
  at(x: number, y: number): number; holds(node: number): boolean; takes(what: number, id: number, x: number, y: number, mouse: boolean): boolean; wheel(x: number, y: number): boolean;
  pick(node: number): boolean; key(code: number): boolean; typed(text: string): boolean;
}
let makeSelects: ((screen: Screen) => SelectLists) | undefined;
export function setSelects(make: (screen: Screen) => SelectLists): void { makeSelects = make; }
export function newBook(sheet: Stylesheet, width: number, height: number, dark: boolean): StyleBook {
  return new StyleBook(loadSheet(sheet, width, height, dark), { width, height, rootFontSize: 16, time: 0 });
}
export class Screen {
  tree: Tree;
  root: number;
  sheet: Stylesheet;
  width: number;
  height: number;
  scale: number;
  // The time of the last frame, and when the next one is needed without anything new: 0 = the next one of the display, Infinity = none.
  now = 0;
  wake = 0;
  dirty = true;

  // The finger that is down: where it went down, where it is and what is below it.
  finger = -1;
  mouse = false;
  downX = 0;
  downY = 0;
  x = 0;
  y = 0;
  pressed: Place | undefined = undefined;
  // The closest box under the finger when it went down, also one that an element makes for itself: where a scroll starts to look.
  under: Place | undefined = undefined;
  // It stopped something that moved: that is all it does.
  stopped = false;
  // It went further than a touch does: it only scrolls from here on, or does nothing.
  strayed = false;
  pressAt = NEVER;
  releaseAt = NEVER;
  // What moves with the finger, along which axis, from where, and where the finger was then.
  moving: Place | undefined = undefined;
  across = false;
  base = 0;
  grip = 0;
  speed = new Speed();
  // What goes on after it: how far, since when (NOW = the next frame), for how long; and along the other axis, when the app asked for both.
  thrown = 0;
  thrownAt = 0;
  thrownFor = 0;
  baseToo = 0;
  thrownToo = 0;
  hoverX = -1;
  hoverY = -1;

  focus: Place | undefined = undefined;
  // The one the app was told about.
  told: Place | undefined = undefined;
  // What gets the click once those that lost and got the focus were told.
  clicked: Place | undefined = undefined;
  valueBefore = "";
  // The fields a person was in, while they are there.
  fields: Place[] = [];
  blinkAt = NEVER;
  selecting = false;
  lastClick = -NEVER;
  clickX = 0;
  clickY = 0;
  clicks = 0;
  // px of the window a keyboard covers.
  covered = 0;
  scrolledPlaces: Place[] = [];
  scrolledFrom: number[] = [];
  // The layout that those that want to know their size were told of.
  sizedAt = -1;
  pages = new PageScrolls(mainPlace);
  // Of the modals and the tabs: the changes of page seen, and those with something still to put back where it was.
  private apart = 0;
  private returning: PageScrolls[] = [];
  modals = new Modals(this);
  selects: SelectLists | undefined = undefined;
  pointers: Pointers;
  // Of the finger that is down: the axes `touch-action` keeps from scrolling, and whether the app prevented what its `pointerdown` does.
  blocked = 0;
  prevented = false;

  // What `prefers-color-scheme` says.
  dark: boolean;

  constructor(app: UINode, sheet: Stylesheet, width: number, height: number, scale: number, dark = false) {
    this.dark = dark;
    this.sheet = sheet;
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.pointers = new Pointers(this, callApp);
    this.tree = newTree(this.bookFor(width, height), width, height);
    this.tree.composer.density = scale;
    this.selects = makeSelects?.(this);
    this.tree.choices = this.selects;
    this.tree.onCarry = (from: Place, to: Place): void => this.follow(from, to);
    this.root = this.tree.mount(app);
  }
  bookFor(width: number, height: number): StyleBook {
    const known = bookShelf?.(this.sheet, width, height, this.dark);
    if (known !== undefined) return known;
    return newBook(this.sheet, width, height, this.dark);
  }
  resize(width: number, height: number, scale: number): void {
    if (width === this.width && height === this.height && scale === this.scale) return;
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.tree.composer.density = scale;
    this.again();
  }
  showDark(on: boolean): void {
    if (on === this.dark) return;
    this.dark = on;
    this.again();
  }
  // The window is closed: the page gives back all it has.
  leave(): void {
    this.tree.unmount();
    this.dropGone();
  }
  // Composes everything again.
  again(): void {
    this.tree.resize(this.bookFor(this.width, this.height), this.width, this.height);
    this.root = this.tree.root;
    this.changed();
  }
  // Everything that has to be on the screen before it is drawn again.
  changed(): void { this.dirty = true; this.wake = 0; }
  // Something changed since the last frame, maybe in the page of another window.
  get late(): boolean { return this.dirty || this.tree.late; }
  follow(from: Place, to: Place): void {
    if (this.pressed === from) this.pressed = to;
    if (this.under === from) this.under = to;
    if (this.moving === from) this.moving = to;
    if (this.focus === from) this.focus = to;
    if (this.told === from) this.told = to;
    if (this.clicked === from) this.clicked = to;
    if (this.uneasy === from) this.uneasy = to;
    if (this.tree.grabbed === from) this.tree.grabbed = to;
    this.pointers.follow(from, to);
    this.selects?.follow(from, to);
    if (this.tree.tops.length > 0) this.modals.follow(from, to);
    const bar = this.barred.indexOf(from);
    if (bar >= 0) this.barred[bar] = to;
    const field = this.fields.indexOf(from);
    if (field >= 0) this.fields[field] = to;
  }
  // Lets a place go on, from a speed in px/s, to where its scroll comes to rest. Returns whether it goes anywhere.
  glide(place: Place, across: boolean, speed: number, now: number): boolean {
    const axis = across ? N_X : N_Y, at = across ? place.x : place.y, flies = Math.abs(speed) >= SLOWEST, far = flies ? throwLength(speed) * PX : 0;
    const to = place.kind === P_ELEMENT && snaps(addressOf(place.node), axis) ? snapPoint(addressOf(place.node), axis, at + far) : at + far;
    this.uneasy = undefined;
    if (to === at) { this.stop(); return false; }
    this.moving = this.hold(place);
    this.tree.grabbed = place;
    this.across = across;
    this.base = at;
    this.thrown = to - at;
    this.thrownToo = 0;
    this.thrownFor = flies ? Math.max(GLIDE, throwTime(speed)) : GLIDE;
    this.thrownAt = now;
    this.changed();
    return true;
  }
  // The wheel turned for the last time: what it moved goes to where it comes to rest at once.
  rest(): void {
    const place = this.uneasy;
    this.uneasy = undefined;
    this.snapAt = NEVER;
    if (place === undefined || place.gone) return;
    const n = addressOf(place.node);
    if (snaps(n, N_X)) this.goTo(place, true, snapPoint(n, N_X, place.x));
    if (snaps(n, N_Y)) this.goTo(place, false, snapPoint(n, N_Y, place.y));
    this.tree.grabbed = undefined;
  }
  hold(place: Place): Place { place.held = true; return place; }

  // Brings the page to an instant, in ms. Returns whether it looks different from the last one.
  frame(now: number): boolean {
    this.now = now;
    let next = NEVER;
    if (this.tree.waitsShown()) callApp(() => this.tree.tellShown());
    if (this.pointers.waiting) this.pointers.flush();
    if (now >= this.releaseAt) { this.releaseAt = NEVER; this.light(SELECTOR_STATE_ACTIVE, 0); }
    if (now >= this.pressAt) { this.pressAt = NEVER; this.light(SELECTOR_STATE_ACTIVE, this.pressed?.node ?? 0); }
    if (this.uneasy !== undefined && this.snapAt === NOW) this.snapAt = now + QUIET;
    if (now >= this.snapAt) {
      const place = this.uneasy;
      this.snapAt = NEVER;
      if (place !== undefined && !place.gone) this.glide(place, this.across, 0, now);
    }
    if (this.move(now)) next = 0;
    this.tellScrolls();
    this.tellPictures();
    this.settle();
    if (this.tree.settled < 0 || this.sent) next = 0;
    if (looksFull()) this.again();
    if (this.tree.waiting) { this.tree.settle(); this.dirty = true; if (this.tree.waiting) next = 0; }
    if (this.tree.moving.length > 0 || this.tree.changing.length > 0 || this.tree.events.length > 0) {
      const goes = this.tree.tick(now);
      if (goes) next = 0;
      this.tree.layout();
      this.dirty = this.dirty || goes || this.animated;
      this.animated = goes;
      if (this.tellMotion()) this.settle();
    }
    if (this.tellSizes()) next = 0;
    if (this.tree.waitsShown()) next = 0;
    if (this.focus !== undefined && isText(this.focus) && now >= this.blinkAt) {
      if (ntuiInputBlinkTick() === 1) this.dirty = true;
      this.blinkAt = now + BLINK;
    }
    this.wake = Math.min(next, this.fadeBars(now), this.snapAt, this.pressAt, this.releaseAt, this.focus !== undefined && isText(this.focus) ? this.blinkAt : NEVER);
    const drawn = this.dirty;
    this.dirty = false;
    return drawn;
  }
  animated = false;
  // What moved a little ago, and when, NOW = since the last frame: its scroll bars show.
  barred: Place[] = [];
  barredAt: number[] = [];
  // The one with the bar the mouse is on, or holds (`barHeld`), and which of its bars. A bar that is held: where the contents begin in the window, how much of them shows and how far
  // into the thumb the mouse is, along it and in units.
  bar: Place | undefined = undefined;
  barAcross = false;
  barHeld = false;
  barStart = 0;
  barSeen = 0;
  barGrip = 0;
  // The mouse is on a bar of this node, 0 = none.
  meetBar(node: number): void {
    const place = node === 0 ? undefined : this.tree.placeOf(node), left = this.bar;
    if (place === left && (place === undefined || this.barAcross === touchedAcross)) return;
    this.bar = place === undefined ? undefined : this.hold(place);
    this.barAcross = touchedAcross;
    if (left !== undefined && !left.gone) this.showBars(left);
    if (place !== undefined) this.showBars(place);
    this.changed();
  }
  showBars(place: Place): void {
    const bar = this.barred.indexOf(place);
    if (bar >= 0) this.barredAt[bar] = NOW; else { this.barred.push(this.hold(place)); this.barredAt.push(NOW); }
  }
  // The mouse goes down. Returns whether it takes a bar: it is of the window, and the page hears nothing of it. Beside the thumb, the thumb comes to it.
  takeBar(id: number, x: number, y: number): boolean {
    this.at(x, y);
    this.meetBar(touchedBar);
    const place = this.bar;
    if (place === undefined) return false;
    this.stop();
    this.uneasy = undefined;
    this.snapAt = NEVER;
    this.finger = id;
    this.mouse = this.barHeld = true;
    this.barSeen = touchedSeen;
    this.barStart = Math.floor((this.barAcross ? x : y) * PX) - touchedAlong;
    const into = intoThumb(addressOf(place.node), this.barAcross ? N_X : N_Y, touchedAlong, touchedSeen, this.barAcross ? place.x : place.y), on = into >= 0 && into < thumbLong;
    this.barGrip = on ? into : thumbLong / 2;
    if (!on) this.dragBar(x, y);
    return true;
  }
  dragBar(x: number, y: number): void {
    const place = this.bar;
    if (place === undefined || place.gone) return;
    const to = scrollOfThumb(addressOf(place.node), this.barAcross ? N_X : N_Y, Math.floor((this.barAcross ? x : y) * PX) - this.barStart - this.barGrip, this.barSeen);
    if (to === (this.barAcross ? place.x : place.y)) return;
    this.noteScroll(place);
    this.goTo(place, this.barAcross, to);
  }
  leaveBar(x: number, y: number): void {
    const place = this.bar;
    this.finger = -1;
    this.barHeld = false;
    if (place !== undefined && !place.gone) this.comeToRest(place, this.barAcross);
    this.hover(x, y);
  }
  // Returns when they change again.
  fadeBars(now: number): number {
    let next = NEVER;
    for (let i = this.barred.length - 1; i >= 0; i--) {
      const place = this.barred[i]!, held = place === this.moving || place === this.bar;
      if (held || this.barredAt[i] === NOW) this.barredAt[i] = now;
      const left = this.barredAt[i]! + BARS_STAY - now, shows = left >= 0 ? 255 : Math.max(0, 255 + Math.floor(left * 255 / BARS_FADE));
      if (!place.gone && shows !== place.bars) {
        place.bars = shows;
        setScroll(addressOf(place.node), place.x, place.y, shows);
        this.dirty = true;
      }
      if (place.gone || shows === 0) { this.barred.splice(i, 1); this.barredAt.splice(i, 1); }
      else if (!held) next = Math.min(next, left > 0 ? now + left : 0);
    }
    return next;
  }
  // What a wheel, or a finger that stopped a throw, left on its way, and when it goes on.
  uneasy: Place | undefined = undefined;
  snapAt = NEVER;
  // Writes the quads of the page and returns how many there are.
  paint(out: number, room: number): number {
    this.showCaret();
    startTops();
    for (const top of this.tree.tops) if (!top.place.gone) addTop(addressOf(top.place.node));
    this.selects?.paint();
    setMouseBar(this.bar === undefined || this.bar.gone ? 0 : this.bar.node, this.barAcross);
    return paintPage(this.root, this.width * PX, this.height * PX, this.scale, out, room);
  }
  // The color that CSS gives to the window through <html> or <body>, as in S_FILL and with nothing behind it. -1 = none.
  get canvas(): number { const given = this.tree.book.canvas; return given >>> 24 !== 0 ? overWhite(given) : -1; }
  // The color that is all around the contents: that one or, without it, that of the outermost box that covers the page and has one.
  // The window has it where the page does not reach, as behind the bars of the system.
  get backdrop(): number {
    const given = this.canvas;
    if (given !== -1) return given;
    // A box covers the page when it reaches its last pixel. A screen of 376.6 px has no box of just that size.
    const near = PX / 2 / this.scale, wide = this.width * PX - near, tall = this.height * PX - near, end = this.root + mem.readI32(this.root, N_SPAN) * NODE;
    for (let n = this.root + NODE; n < end; n += NODE) {
      if (mem.readI32(n, N_W) < wide || mem.readI32(n, N_H) < tall) break;
      const fill = mem.readI32(styleOf(n), S_FILL);
      if (fill >>> 24 !== 0) return overWhite(fill);
    }
    return -1;
  }
  // What the signals that changed ask for. What changes because it was laid out enters the same frame.
  settle(): void {
    for (let round = 0; round < 4; round++) {
      this.leavePage();
      if (this.tree.update()) this.dirty = true;
      if (this.pages.arrive(this.tree)) this.sent = this.dirty = true;
      if (this.returning.length > 0) this.arriveApart();
      this.dropGone();
      this.selects?.sync();
      const met = this.modals.meet();
      this.scrollWanted();
      const eager = this.tree.eager, moved = this.focusWanted(takeFocusWanted());
      this.tree.eager = undefined;
      if (eager !== undefined && !eager.gone && this.focus === undefined && takesFocus(eager) && this.modals.admits(eager)) { this.setFocus(eager, true); this.tellFocus(); }
      this.findNamed();
      this.syncFocused();
      if (eager !== undefined || moved || met) continue;
      if (!this.tree.waitsLaidOut()) return;
      callApp(() => this.tree.tellLaidOut());
      round = -1;
    }
  }
  // Says if it gave the focus to the element with this id.
  private focusWanted(id: string): boolean {
    if (id === "") return false;
    const place = this.tree.places.find((one) => takesFocus(one) && "#" + one.element!.id === id && this.isShown(one) && this.modals.admits(one));
    if (place === undefined || place === this.focus) return false;
    this.setFocus(place, true);
    this.tellFocus();
    return true;
  }
  // Goes where the app asked. One box at a time goes smoothly: the one before gets to its place at once.
  private scrollWanted(): void {
    for (const wish of takeScrollWishes()) {
      const place = this.tree.places.find((one) => one.kind === P_ELEMENT && one.element !== undefined && "#" + one.element.id === wish.id && this.isShown(one));
      if (place === undefined) continue;
      const own = this.moving === place, dragged = this.moving !== undefined && this.thrownFor === 0;
      if (own) this.stop();
      if (this.uneasy === place) { this.uneasy = undefined; this.snapAt = NEVER; }
      const x = this.placeFor(place, true, wish.left), y = this.placeFor(place, false, wish.top);
      if (x === place.x && y === place.y) continue;
      this.noteScroll(place);
      if (!wish.smooth || (dragged && !own)) { this.goTo(place, true, x); this.goTo(place, false, y); this.sent = true; continue; }
      this.finishFlight();
      const across = Math.abs(x - place.x) >= Math.abs(y - place.y);
      this.moving = this.hold(place);
      this.tree.grabbed = place;
      this.across = across;
      this.base = across ? place.x : place.y;
      this.thrown = (across ? x : y) - this.base;
      this.baseToo = across ? place.y : place.x;
      this.thrownToo = (across ? y : x) - this.baseToo;
      this.thrownFor = GLIDE;
      this.thrownAt = NOW;
      this.changed();
    }
  }
  private placeFor(place: Place, across: boolean, wanted: number | undefined): number {
    const n = addressOf(place.node), axis = across ? N_X : N_Y;
    if (wanted === undefined || (mem.readI32(styleOf(n), S_FLAGS) & (across ? F_PAN_X : F_PAN_Y)) === 0) return across ? place.x : place.y;
    const at = withinRoom(n, axis, Math.round(wanted * PX));
    return snaps(n, axis) ? snapPoint(n, axis, at) : at;
  }
  private finishFlight(): void {
    const place = this.moving;
    if (place === undefined || this.thrownFor === 0) return;
    this.noteScroll(place);
    this.goTo(place, this.across, this.base + this.thrown);
    if (this.thrownToo !== 0) this.goTo(place, !this.across, this.baseToo + this.thrownToo);
    this.sent = true;
    this.stop();
  }
  dropGone(): void {
    if (this.pressed?.gone) this.pressed = undefined;
    if (this.under?.gone) this.under = undefined;
    if (this.moving?.gone) this.stop();
    if (this.told?.gone) this.told = undefined;
    if (this.focus?.gone) {
      if (isText(this.focus)) ntuiInputModelBlur();
      this.focus = undefined;
      this.blinkAt = NEVER;
      this.dirty = true;
    }
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const field = this.fields[i]!;
      if (!field.gone) continue;
      ntuiInputModelForget(field.field);
      this.fields.splice(i, 1);
    }
  }

  // The number of the node at a point in px, 0 = none.
  // Beside a modal is the modal itself.
  at(x: number, y: number): number {
    // An open list answers alone.
    const listed = this.selects === undefined ? -1 : this.selects.at(x, y);
    if (listed >= 0) return listed;
    const { modals } = this, top = modals.top, node = nodeAt(this.root, Math.floor(x * PX), Math.floor(y * PX), this.scale, top === undefined || top.gone ? 0 : addressOf(top.node));
    modals.beside = top !== undefined && node === 0;
    return top !== undefined && node === 0 ? top.node : node;
  }
  private canKeep(place: Place | undefined): boolean { return place !== undefined && !place.gone && this.isShown(place) && this.modals.admits(place); }
  // A modal opened, or the last one closed: what is behind it lets go of the finger and of the focus, and gets back the one it had.
  goInside(back: Place | undefined): void {
    if (this.barHeld) this.leaveBar(-1, 0);
    else if (this.finger >= 0 && (this.pressed === undefined || !this.modals.admits(this.pressed))) this.cancel();
    this.setFocus(this.canKeep(this.focus) ? this.focus : this.canKeep(back) ? back : undefined, false);
    this.tellFocus();
    if (this.hoverX >= 0) this.hover(this.hoverX, this.hoverY);
    this.changed();
  }
  // What the back of the system does before it goes to another page. Returns whether a modal took it.
  closeModal(): boolean {
    if (!this.modals.leave(false)) return false;
    this.settle();
    return true;
  }
  tellApp(call: () => void): void { callApp(call); }
  // Whether what is at a point in px is a component of the system: what happens there is for it.
  nativeAt(x: number, y: number): boolean { return this.tree.natives.length > 0 && this.tree.placeOf(this.at(x, y))?.native !== undefined; }
  // The closest place that holds a node, itself included, whoever made it.
  private boxOf(node: number): Place | undefined {
    for (let n = node; n > 0;) {
      const place = this.tree.placeOf(n), up = mem.readI32(addressOf(n), N_UP);
      if (place !== undefined) return place;
      if (up === 0) return undefined;
      n -= up;
    }
    return undefined;
  }
  private around(place: Place): Place | undefined {
    const up = mem.readI32(addressOf(place.node), N_UP);
    return up === 0 ? undefined : this.boxOf(place.node - up);
  }
  // The element with a place that holds a node, itself included. A box that an element makes is the element itself.
  holderOf(node: number): Place | undefined {
    for (let n = node; n > 0;) {
      const place = this.tree.placeOf(n), up = mem.readI32(addressOf(n), N_UP);
      if (place !== undefined && (place.element === undefined || !(isMadeName(place.element.tagName) || place.element.tagName === "select-list" || (partOfSegmented !== undefined && partOfSegmented(place.element.tagName))))) return place;
      if (up === 0) return undefined;
      n -= up;
    }
    return undefined;
  }
  above(place: Place): Place | undefined {
    const up = mem.readI32(addressOf(place.node), N_UP);
    return up === 0 ? undefined : this.holderOf(place.node - up);
  }
  // Gives a state to what holds a node, and takes it from the rest.
  light(bit: number, node: number): void {
    let any = false;
    for (const place of this.tree.places) {
      if (place.kind !== P_ELEMENT || (place.inside.reacts & bit) === 0) continue;
      const on = node > 0 && place.node <= node && node < place.node + mem.readI32(addressOf(place.node), N_SPAN);
      if (this.tree.setState(place, on ? bit : 0, on ? 0 : bit)) any = true;
    }
    if (!any) return;
    this.tree.layout();
    this.changed();
  }

  pointer(what: number, id: number, x: number, y: number, now: number, mouse: boolean): void {
    if (this.selects !== undefined && this.selects.takes(what, id, x, y, mouse)) return;
    if (mouse && this.finger < 0 && what === POINTER_DOWN && this.takeBar(id, x, y)) return;
    if (this.barHeld && this.finger === id) { if (what === POINTER_MOVE) this.dragBar(x, y); else this.leaveBar(what === POINTER_UP ? x : -1, y); return; }
    // `touch-action` is of what was there when the finger touched: what the app does on `pointerdown` may take it away.
    const blocked = what === POINTER_DOWN && !mouse && anyTouchAction ? touchBlocked(this.root, this.at(x, y)) : 0;
    // Every pointer tells the elements; only the first finger moves the page and clicks.
    const prevented = this.tree.hears && this.tellPointer(what, id, x, y, mouse);
    if (what === POINTER_DOWN) { if (this.finger < 0) { this.prevented = prevented; this.blocked = blocked; this.down(id, x, y, now, mouse); } return; }
    if (this.finger !== id) { if (this.finger < 0 && mouse && what !== POINTER_UP) this.hover(what === POINTER_MOVE ? x : -1, y); return; }
    if (what === POINTER_MOVE) this.drag(x, y, now);
    else if (what === POINTER_UP) {
      this.up(x, y, now);
      // A press that ended as no click (the mouse chose words, or left) gave the focus too.
      if (this.told !== this.focus) { this.tellFocus(); this.settle(); }
    }
    else this.cancel();
  }
  // Returns whether the app prevented what a `pointerdown` does by itself.
  tellPointer(what: number, id: number, x: number, y: number, mouse: boolean): boolean {
    if (what === POINTER_DOWN) return this.pointers.down(id, x, y, mouse);
    if (what === POINTER_MOVE) this.pointers.move(id, x, y, mouse);
    else if (what === POINTER_UP) this.pointers.up(id, x, y);
    else this.pointers.cancel(id);
    return false;
  }
  down(id: number, x: number, y: number, now: number, mouse: boolean): void {
    this.finger = id;
    this.mouse = mouse;
    this.downX = x;
    this.downY = y;
    this.x = x;
    this.y = y;
    const node = this.at(x, y), left = touchedX, holder = this.holderOf(node);
    this.modals.pressedBeside = this.modals.beside;
    const flying = this.moving !== undefined && this.thrownFor > 0;
    // A finger on what flies takes it, and that is all it does. The mouse, and a finger elsewhere, click while it goes on.
    this.stopped = flying && !mouse && this.isIn(this.moving!, node);
    this.strayed = false;
    if (this.stopped || !flying) {
      this.uneasy = this.stopped ? this.moving : undefined;
      this.snapAt = NEVER;
      this.stop();
    }
    this.speed.clear();
    this.speed.add(now, x, y);
    this.pressed = holder === undefined ? undefined : this.hold(holder);
    if (this.stopped) return;
    const under = this.boxOf(node);
    this.under = under === undefined ? undefined : this.hold(under);
    if (mouse) {
      this.clicks = now - this.lastClick < TWICE && Math.abs(x - this.clickX) <= SAME_SPOT && Math.abs(y - this.clickY) <= SAME_SPOT ? this.clicks + 1 : 1;
      this.lastClick = now;
      this.clickX = x;
      this.clickY = y;
      if (!this.prevented && (this.selects === undefined || !this.selects.holds(node))) {
        const field = this.fieldAt(node);
        this.focusFrom(field);
        if (field !== undefined && isText(field)) { this.putCaret(field, node, left, x, y, this.clicks > 1, false); this.selecting = true; }
      }
      this.light(SELECTOR_STATE_ACTIVE, node);
    } else if (holder !== undefined) { this.pressAt = now + PRESS_AFTER; this.wake = Math.min(this.wake, this.pressAt); }
  }
  isIn(place: Place, node: number): boolean {
    return place.kind === P_PAGE || (node >= place.node && node < place.node + mem.readI32(addressOf(place.node), N_SPAN));
  }
  drag(x: number, y: number, now: number): void {
    this.x = x;
    this.y = y;
    this.speed.add(now, x, y);
    if (this.moving !== undefined && this.thrownFor === 0) { this.changed(); return; }
    if (this.mouse) {
      if (!this.selecting || this.focus === undefined) return;
      const text = addressOf(this.focus.node + 1), left = pagePosition(this.root, text, N_X) - this.scrolledAcross(this.focus);
      this.putCaret(this.focus, this.focus.node + 1, left, x, y, false, true);
      return;
    }
    const dx = x - this.downX, dy = y - this.downY, across = Math.abs(dx) > Math.abs(dy), far = across ? dx : dy;
    if (!this.strayed && Math.hypot(dx, dy) > SLOP) { this.strayed = true; this.pressAt = NEVER; this.light(SELECTOR_STATE_ACTIVE, 0); }
    if (Math.abs(far) <= SLOP) return;
    // A gesture that started on an axis that may not scroll never does, as in Chrome.
    if ((this.blocked & (across ? BLOCKS_X : BLOCKS_Y)) !== 0) { this.blocked = BLOCKS_X | BLOCKS_Y; return; }
    // Where nobody listens, the page still scrolls, as with the wheel.
    const place = this.scrollerFrom(this.under ?? this.pressed ?? this.tree.places[0]!, across, far);
    if (place === undefined) return;
    this.take(place, across, far > 0 ? SLOP : -SLOP);
    this.changed();
  }
  // The nearest box around a place that can move the way a finger goes, or the page.
  scrollerFrom(from: Place, across: boolean, way: number): Place | undefined {
    const { top } = this.modals;
    if (top !== undefined && !this.isIn(top, from.node)) return undefined;
    for (let place: Place | undefined = from; place !== undefined; place = this.around(place)) {
      if (this.canMove(place, across, way)) return place;
      // The page behind a modal stays where it is, and so does what is around a box that keeps its scroll.
      if (place === top || place.kind !== P_PAGE && (keptScroll(styleOf(addressOf(place.node))) & (across ? HAS_KEEPS_X : HAS_KEEPS_Y)) !== 0) return undefined;
    }
    const page = this.tree.places[0]!;
    return this.canMove(page, across, way) ? page : undefined;
  }
  canMove(place: Place, across: boolean, way: number): boolean {
    if (place.kind !== P_PAGE && (mem.readI32(styleOf(addressOf(place.node)), S_FLAGS) & (across ? F_PAN_X : F_PAN_Y)) === 0) return false;
    const at = across ? place.x : place.y, back = place.kind !== P_PAGE && startsAtEnd(addressOf(place.node), across ? N_X : N_Y);
    if (back) return way > 0 ? at > -this.roomOf(place, across) : at < 0;
    return way > 0 ? at > 0 : at < this.roomOf(place, across);
  }
  roomOf(place: Place, across: boolean): number {
    const axis = across ? N_X : N_Y;
    return place.kind === P_PAGE ? pageRoom(this.root, axis, (across ? this.width : this.height) * PX) : scrollRoom(addressOf(place.node), axis);
  }
  take(place: Place, across: boolean, slop: number): void {
    this.moving = this.hold(place);
    this.tree.grabbed = place;
    this.uneasy = undefined;
    this.across = across;
    this.base = across ? place.x : place.y;
    this.grip = (across ? this.downX : this.downY) + slop;
    this.thrownFor = 0;
    this.noteScroll(place);
  }
  stop(): void { this.moving = undefined; this.thrownFor = 0; this.tree.grabbed = undefined; }
  up(x: number, y: number, now: number): void {
    this.finger = -1;
    this.selecting = false;
    this.x = x;
    this.y = y;
    const pressed = this.pressed, moving = this.thrownFor === 0 ? this.moving : undefined;
    this.pressed = this.under = undefined;
    if (moving !== undefined) {
      this.pressAt = NEVER;
      // Where the finger was last, before it goes on by itself.
      this.move(now);
      const speed = -this.speed.along(this.across, now);
      this.glide(moving, this.across, speed, now);
      this.changed();
      return;
    }
    if (this.uneasy !== undefined && !this.uneasy.gone) this.glide(this.uneasy, this.across, 0, now);
    if (this.strayed) return;
    if (this.pressAt !== NEVER && pressed !== undefined) { this.pressAt = NEVER; this.light(SELECTOR_STATE_ACTIVE, pressed.node); this.releaseAt = now + PRESS_SHOWS; this.wake = Math.min(this.wake, this.releaseAt); }
    else if (this.releaseAt === NEVER) this.light(SELECTOR_STATE_ACTIVE, 0);
    const node = this.at(x, y), left = touchedX, beside = this.modals.beside && this.modals.pressedBeside ? this.modals.top : undefined, captured = this.mouse ? this.pointers.clickAt : undefined;
    // Beside everything, or over what listens to nothing: only the focus goes away.
    if (pressed === undefined && !this.stopped && this.holderOf(node) === undefined) { this.click(0, x, y); return; }
    if (this.stopped || pressed === undefined || pressed.gone) return;
    // The mouse that the app captured clicks who has it, wherever it is let go.
    if (captured !== undefined && !captured.gone) { this.clickAfterFocus(captured, captured.node, x, y); return; }
    if (node < pressed.node || node >= pressed.node + mem.readI32(addressOf(pressed.node), N_SPAN)) return;
    if (!this.mouse && !this.prevented && (this.selects === undefined || !this.selects.holds(node))) {
      const field = this.fieldAt(node), again = field !== undefined && field === this.focus;
      this.clicks = again && now - this.lastClick < TWICE ? 2 : 1;
      this.lastClick = now;
      this.focusFrom(field);
      if (field !== undefined && isText(field)) this.putCaret(field, node, left, x, y, this.clicks > 1, false);
    }
    this.clickAfterFocus(this.holderOf(node) ?? pressed, node, x, y);
    if (beside !== undefined && beside === this.modals.top) { this.modals.leave(true); this.settle(); }
  }
  // As in Chrome, who loses and who gets the focus know before the click, which is of the page they leave: with what they wrote, and no click
  // when they took its element away.
  clickAfterFocus(place: Place, node: number, x: number, y: number): void {
    if (this.told === this.focus || this.labels(place)) { this.click(node, x, y); return; }
    this.clicked = this.hold(place);
    this.tellFocus();
    this.settle();
    const hit = this.clicked;
    this.clicked = undefined;
    if (!hit.gone) this.click(hit.node, x, y);
  }
  // Whether a place is in the <label> of the field that the app knows has the focus: the click gives it back, so nobody hears it left.
  labels(place: Place): boolean {
    for (let at: Place | undefined = place; at !== undefined && this.told !== undefined; at = this.above(at)) if (at.element?.tagName === "label") return this.controlOf(at, at.element) === this.told;
    return false;
  }
  cancel(): void {
    this.finger = -1;
    this.selecting = false;
    this.pressed = this.under = undefined;
    this.pressAt = NEVER;
    if (this.moving !== undefined && this.thrownFor === 0) { this.changed(); this.stop(); }
    this.light(SELECTOR_STATE_ACTIVE, 0);
  }
  hover(x: number, y: number): void {
    this.hoverX = x;
    this.hoverY = y;
    if (this.barHeld) return;
    const node = x < 0 ? 0 : this.at(x, y);
    // On a bar, the mouse is on what scrolls and not on what is below.
    this.light(SELECTOR_STATE_HOVER, x >= 0 && touchedBar !== 0 ? touchedBar : node);
    this.meetBar(x >= 0 ? touchedBar : 0);
  }
  // A wheel or two fingers on a trackpad: what is below the pointer goes `dx` and `dy` px further.
  wheel(x: number, y: number, dx: number, dy: number): void {
    this.stop();
    if (this.selects !== undefined && this.selects.wheel(x, y)) return;
    const from = this.boxOf(this.at(x, y)) ?? this.tree.places[0]!;
    for (const across of [true, false]) {
      const by = across ? dx : dy;
      if (by === 0) continue;
      const place = this.scrollerFrom(from, across, -by);
      if (place === undefined) continue;
      this.noteScroll(place);
      this.goTo(place, across, (across ? place.x : place.y) + by * PX);
      this.comeToRest(place, across);
    }
    if (this.hoverX >= 0) this.hover(x, y);
  }
  // Nothing holds it, and it goes to where it comes to rest.
  comeToRest(place: Place, across: boolean): void {
    if (place.kind !== P_ELEMENT || !snaps(addressOf(place.node), across ? N_X : N_Y)) return;
    this.uneasy = this.hold(place);
    this.tree.grabbed = place;
    this.across = across;
    this.snapAt = NOW;
  }

  // Moves what the finger holds or threw. Returns whether it goes on by itself.
  move(now: number): boolean {
    const place = this.moving;
    if (place === undefined) return false;
    if (this.thrownAt === NOW) this.thrownAt = now;
    const flying = this.thrownFor > 0, part = flying ? (now - this.thrownAt) / this.thrownFor : 0;
    const wanted = Math.round(flying ? this.base + this.thrown * throwPart(part) : this.base + (this.grip - (this.across ? this.x : this.y)) * PX);
    if (flying && this.thrownToo !== 0) this.goTo(place, !this.across, Math.round(this.baseToo + this.thrownToo * throwPart(part)));
    if (wanted !== (this.across ? place.x : place.y)) {
      const further = this.goTo(place, this.across, wanted);
      // Rows that turned out to be taller or shorter than expected.
      this.base += further;
      if (flying && !this.canMove(place, this.across, -this.thrown)) { this.stop(); return false; }
    }
    if (!flying) return false;
    if (part >= 1) { this.stop(); return false; }
    return true;
  }
  // Another page is coming: what goes on around it starts from its beginning.
  leavePage(): void {
    this.toStart(this.pages.leave(this.tree));
    if (this.apart === movesApart()) return;
    this.apart = movesApart();
    for (const own of scrollsApart(this.tree)) {
      this.toStart(own.leave(this.tree));
      if (own.wanted.length > 0 && this.returning.indexOf(own) < 0) this.returning.push(own);
    }
  }
  private arriveApart(): void {
    for (const own of this.returning) if (own.arrive(this.tree)) this.sent = this.dirty = true;
    this.returning = this.returning.filter((own) => own.wanted.length > 0);
  }
  private toStart(scrolled: Place[] | undefined): void {
    if (scrolled === undefined) return;
    this.stop();
    this.uneasy = undefined;
    for (const place of scrolled) {
      this.noteScroll(place);
      this.tree.scrollTo(place, 0, 0);
      this.sent = this.dirty = true;
    }
  }
  // Something was scrolled without the person, and the app hears of it in the next frame.
  sent = false;
  // Returns how much the page itself moved it besides that.
  goTo(place: Place, across: boolean, to: number): number {
    const tree = this.tree;
    // The person goes somewhere else.
    this.pages.wanted = [];
    const was = across ? place.x : place.y;
    tree.scrollTo(place, across ? to : place.x, across ? place.y : to);
    if (place.kind === P_ELEMENT && (across ? place.x : place.y) !== was) {
      this.showBars(place);
    }
    const there = across ? place.x : place.y;
    tree.settle();
    this.changed();
    return (across ? place.x : place.y) - there;
  }
  noteScroll(place: Place): void {
    if (this.scrolledPlaces.indexOf(place) >= 0) return;
    this.scrolledPlaces.push(place);
    this.scrolledFrom.push(place.x, place.y);
  }
  // Tells the elements, and those around them, what began and ended. Returns whether there was anything to tell.
  tellMotion(): boolean {
    const events = this.tree.events;
    if (events.length === 0) return false;
    this.tree.events = [];
    for (const { place, code, name, seconds } of events) {
      const own = place.element?.tagName ?? "", pseudoElement = isMadeName(own) ? own : "", target = pseudoElement === "" ? place.element : this.holderOf(place.node)?.element;
      if (target === undefined || place.gone) continue;
      for (let node = place.node; ; node -= mem.readI32(addressOf(node), N_UP)) {
        const e = this.tree.placeOf(node)?.element;
        if (e !== undefined && code < E_ANIMATION) {
          const type = code === E_RUN ? "transitionrun" : code === E_START ? "transitionstart" : code === E_END ? "transitionend" : "transitioncancel";
          const handler = transitionHandler(e.props, code);
          if (handler !== undefined) callApp(() => handler({ type, propertyName: name, elapsedTime: seconds, pseudoElement, target, currentTarget: e }));
        } else if (e !== undefined) {
          const type = code === E_ANIMATION ? "animationstart" : code === E_ITERATION ? "animationiteration" : "animationend";
          const handler = animationHandler(e.props, code);
          if (handler !== undefined) callApp(() => handler({ type, animationName: name, elapsedTime: seconds, pseudoElement, target, currentTarget: e }));
        }
        if (addressOf(node) === this.root) break;
      }
    }
    return true;
  }
  tellPictures(): void {
    for (const place of this.tree.pictureNews()) {
      const e = place.element, picture = pictures[place.picture]!, there = picture.state > 0;
      if (e === undefined) continue;
      const handler = there ? e.props.onLoad : e.props.onError;
      if (handler !== undefined) callApp(() => handler({ type: there ? "load" : "error", src: picture.source, naturalWidth: picture.width, naturalHeight: picture.height, reason: picture.reason }));
    }
  }
  // Tells what wants to know it where it is and how large, before the frame is drawn. What the app changes for it is laid out and told in turn.
  // Returns whether it was still changing after a few times: the next frame goes on, so that two that push each other do not stop the app.
  tellSizes(): boolean {
    for (let round = 0; round < 4; round++) {
      if (this.tree.laid === this.sizedAt) return false;
      this.sizedAt = this.tree.laid;
      let any = false;
      for (const place of this.tree.sized.slice()) if (this.tellSize(place)) any = true;
      if (!any) return false;
      this.settle();
    }
    return this.tree.laid !== this.sizedAt;
  }
  tellSize(place: Place): boolean {
    const e = place.element, handler = e === undefined ? undefined : e.props.onLayout;
    if (place.gone || e === undefined || handler === undefined) return false;
    const n = addressOf(place.node), none = (mem.readI32(styleOf(n), S_FLAGS) & F_NONE) !== 0, was = place.box;
    const x = none ? 0 : mem.readI32(n, N_X), y = none ? 0 : mem.readI32(n, N_Y), width = none ? 0 : mem.readI32(n, N_W), height = none ? 0 : mem.readI32(n, N_H);
    if (was !== undefined && was[0] === x && was[1] === y && was[2] === width && was[3] === height) return false;
    place.box = [x, y, width, height];
    callApp(() => handler({ type: "layout", x: x / PX, y: y / PX, width: width / PX, height: height / PX, target: e, currentTarget: e }));
    return true;
  }
  tellScrolls(): void {
    this.sent = false;
    if (this.scrolledPlaces.length === 0) return;
    const places = this.scrolledPlaces, from = this.scrolledFrom;
    this.scrolledPlaces = [];
    this.scrolledFrom = [];
    for (let i = 0; i < places.length; i++) {
      const place = places[i]!, e = place.element, dx = place.x - from[i * 2]!, dy = place.y - from[i * 2 + 1]!, handler = e === undefined ? undefined : e.props.onScroll;
      if (e !== undefined && handler !== undefined && !place.gone && (dx !== 0 || dy !== 0)) {
        callApp(() => handler({
          type: "scroll", x: this.x, y: this.y, deltaX: dx / PX, deltaY: dy / PX, scrollX: place.x / PX, scrollY: place.y / PX, maxScrollX: this.roomOf(place, true) / PX, maxScrollY: this.roomOf(place, false) / PX,
          target: e, currentTarget: e,
        }));
      }
    }
    if (this.moving !== undefined && !this.moving.gone) this.noteScroll(this.moving);
  }

  // The first element from a node up that does something with a click is the only one that gets it.
  click(node: number, x: number, y: number): void {
    if (this.selects !== undefined && this.selects.pick(node)) return;
    if (node === 0) this.focusFrom(undefined);
    const target = this.holderOf(node)?.element;
    for (let place = this.holderOf(node); place !== undefined && target !== undefined; place = this.above(place)) {
      const e = place.element;
      if (e === undefined) continue;
      const kind = e.tagName === "input" || e.tagName === "label" ? controlKind(e) : 0, onPress = e.props.onPress, onClick = e.props.onClick;
      const control = kind === 3 ? this.controlOf(place, e) : undefined, form = sends(e) ? this.formOf(place) : undefined, details = place.kind === P_ELEMENT && isHead(place.inside.node) ? this.tree.placeOf(place.node - mem.readI32(addressOf(place.node), N_UP)) : undefined;
      if (kind !== 1 && kind !== 2 && control === undefined && form === undefined && onPress === undefined && onClick === undefined && details === undefined && !isLink(e) && e.tagName !== "select") continue;
      if (isOff(place)) break;
      if (kind === 1 || kind === 2) this.toggle(place, e);
      else if (e.tagName === "select") { this.setFocus(place, false); this.selects?.toggle(place); }
      else if (control !== undefined) {
        const own = control.element!;
        if (isText(control)) { if (node < control.node || node >= control.node + mem.readI32(addressOf(control.node), N_SPAN)) this.focusFrom(isOff(control) ? undefined : control); }
        else if (!isOff(control)) { if (controlKind(own) !== 0) this.toggle(control, own); this.setFocus(control, false); }
      }
      if (onPress !== undefined) callApp(() => onPress({ type: "press", x, y, target, currentTarget: e }));
      else if (onClick !== undefined) callApp(() => onClick({ type: "click", x, y, target, currentTarget: e }));
      if (isLink(e)) callApp(() => followLink(attributeText(e, "href")));
      if (details !== undefined) this.unfold(details);
      if (form !== undefined) tell(form, form.props.onSubmit, "submit");
      break;
    }
    if (node !== 0) this.selects?.clicked(node);
    this.tellFocus();
    this.settle();
  }
  unfold(place: Place): void {
    const e = place.element!, open = !(place.checked ?? openOf(e)), onToggle = e.props.onToggle;
    this.check(place, open);
    this.tree.layout();
    this.changed();
    if (onToggle !== undefined) callApp(() => onToggle({ type: "toggle", open, target: e, currentTarget: e }));
  }
  // The form around a place, when it hears of being sent.
  formOf(place: Place): UIElement | undefined {
    for (let up = this.above(place); up !== undefined; up = this.above(up)) if (up.element?.tagName === "form") return up.element;
    return undefined;
  }
  // Enter in a field, as HTML has it: the first button of the form that sends it is pressed. With none, a field that is alone sends it.
  enter(field: Place): void {
    const form = this.formOf(field);
    if (form === undefined) return;
    let fields = 0;
    for (const place of this.tree.places) {
      const e = place.element;
      if (place.kind !== P_ELEMENT || e === undefined || (!sends(e) && !(isText(place) && e.tagName === "input")) || this.formOf(place) !== form) continue;
      if (sends(e)) return this.click(place.node, 0, 0);
      fields++;
    }
    if (fields === 1) tell(form, form.props.onSubmit, "submit");
  }
  controlOf(label: Place, e: UIElement): Place | undefined {
    const name = attributeText(e, "htmlFor"), end = label.node + mem.readI32(addressOf(label.node), N_SPAN);
    for (const place of this.tree.places) {
      const other = place.element;
      if (place.kind !== P_ELEMENT || other === undefined || (other.tagName !== "input" && other.tagName !== "textarea" && other.tagName !== "select")) continue;
      if (name.length > 0 ? other.id === name : place.node > label.node && place.node < end) return place;
    }
    return undefined;
  }
  // A box is checked or not, a dot only gets checked, and takes that from the others of its name.
  toggle(place: Place, e: UIElement): void {
    const dot = controlKind(e) === 2, was = place.checked ?? checkedOf(e);
    if (dot && was) return;
    if (!isControlled(e)) {
      this.check(place, !was);
      const name = attributeText(e, "name");
      if (dot && name.length > 0) {
        for (const other of this.tree.places) {
          const o = other.element;
          if (other === place || other.kind !== P_ELEMENT || o === undefined || o.tagName !== "input" || controlKind(o) !== 2) continue;
          if (attributeText(o, "name") === name && !isControlled(o)) this.check(other, false);
        }
      }
      this.tree.layout();
      this.changed();
    }
    const value = fieldValue(e), target: UICheckedTarget = { type: dot ? "radio" : "checkbox", checked: !was, id: e.id, name: attributeText(e, "name"), value: value.length > 0 ? value : "on", disabled: false };
    callApp(() => {
      checkedHandler(e, "onInput")?.({ type: "input", target, currentTarget: target });
      checkedHandler(e, "onChange")?.({ type: "change", target, currentTarget: target });
    });
  }
  check(place: Place, on: boolean): void {
    place.checked = on;
    const bit = place.element?.tagName === "details" ? SELECTOR_STATE_OPEN : SELECTOR_STATE_CHECKED;
    this.tree.setState(place, on ? bit : 0, bit);
  }

  // What gets the focus from a touch: the field it is in, if a person can write or choose in it, or the closest one with `tabIndex`.
  fieldAt(node: number): Place | undefined {
    for (let place = this.holderOf(node); place !== undefined; place = this.above(place)) if (isText(place) || asksFocus(place) || isControl(place)) return !isOff(place) && (isText(place) || asksFocus(place) || place.element!.tagName === "select" || (segmented !== undefined && segmented(place.element!))) ? place : undefined;
    return undefined;
  }
  focusFrom(field: Place | undefined): void { this.setFocus(field, field !== undefined && isText(field)); }
  setFocus(place: Place | undefined, visible: boolean): void {
    const old = this.focus;
    if (old === place) return;
    if (old !== undefined && isText(old)) {
      this.commit();
      this.change(old);
      ntuiInputModelBlur();
      if (!old.gone) this.tree.scrollTo(old, 0, old.y);
    }
    this.focus = place;
    this.selects?.focused(place);
    if (place !== undefined) {
      this.hold(place);
      if (isText(place)) {
        const e = place.element!;
        if (place.field.length === 0) this.nameField(place, e);
        ntuiInputModelFocus(place.field, place.seed);
        this.valueBefore = ntuiInputGetValue(place.field);
        this.blinkAt = this.now + BLINK;
      }
    }
    if (place === undefined || !isText(place)) this.blinkAt = NEVER;
    this.showFocus(visible);
    this.changed();
  }
  // The app asks for the value of a field by "#" and its id; one without an id, or with that of another, gets a number.
  nameField(place: Place, e: UIElement): void {
    const own = "#" + e.id;
    if (e.id.length > 0 && !this.fields.some((f) => f.field === own)) place.field = own;
    else { names += 1; place.field = "" + names; }
    place.seed = fieldValue(e);
    this.fields.push(place);
  }
  // Fields the app gave a value by id before a person was in them.
  findNamed(): void {
    if (ntuiInputCount() <= this.fields.length) return;
    for (const place of this.tree.places) {
      if (place.field.length > 0 || !isText(place)) continue;
      const e = place.element!;
      if (e.id.length > 0 && ntuiInputHasValue("#" + e.id)) this.nameField(this.hold(place), e);
    }
  }
  showFocus(visible: boolean): void {
    let any = false;
    const own = this.focus, node = own?.node ?? 0;
    for (const place of this.tree.places) {
      if (place.kind !== P_ELEMENT || (place.inside.reacts & (SELECTOR_STATE_FOCUS | SELECTOR_STATE_FOCUS_VISIBLE | SELECTOR_STATE_FOCUS_WITHIN)) === 0) continue;
      let bits = 0;
      if (place === own) bits = SELECTOR_STATE_FOCUS | (visible ? SELECTOR_STATE_FOCUS_VISIBLE : 0);
      if (node > 0 && place.node <= node && node < place.node + mem.readI32(addressOf(place.node), N_SPAN)) bits |= SELECTOR_STATE_FOCUS_WITHIN;
      if (this.tree.setState(place, bits, (SELECTOR_STATE_FOCUS | SELECTOR_STATE_FOCUS_VISIBLE | SELECTOR_STATE_FOCUS_WITHIN) & ~bits)) any = true;
    }
    if (any) this.tree.layout();
  }
  // `blur` and then `focus`, once everything a click does is done.
  tellFocus(): void {
    const old = this.told, place = this.focus;
    if (old === place) return;
    this.told = place;
    if (old !== undefined && old.element !== undefined) tell(old.element, old.element.props.onBlur, "blur");
    if (place !== undefined && place.element !== undefined) tell(place.element, place.element.props.onFocus, "focus");
  }
  // The value is another than when the person came in.
  change(field: Place): void {
    const e = field.element!, value = ntuiInputGetValue(field.field);
    if (value === this.valueBefore) return;
    this.valueBefore = value;
    this.report(field, fieldHandler(e, "onChange"), "change", value);
  }
  // Tells the app about a value. A field whose value the app gives shows what the app says after that.
  report(field: Place, handler: UIFieldEventHandler | undefined, type: "input" | "change", value: string): void {
    if (handler === undefined) return;
    const from = field.element!;
    callApp(() => handler(fieldEvent(type, value, from)));
    if (this.tree.update()) this.dirty = true;
    const now = this.focus !== undefined && field.gone ? this.focus : field, e = now.element!;
    if (now.gone || e.props.value === undefined) return;
    now.seed = fieldValue(e);
    if (now.seed !== ntuiInputGetValue(now.field)) this.setValue(now, now.seed);
  }
  // The caret stays at the end if it was there.
  setValue(field: Place, value: string): void {
    const last = field === this.focus && ntuiInputCaret() === ntuiInputAnchor() && ntuiInputCaret() === ntuiInputGetValue(field.field).length;
    ntuiInputModelSetValue(field.field, value);
    if (last) ntuiInputSetCaret(value.length);
  }
  // What the fields a person was in show: the app may have given one another value, or written its element again.
  syncFocused(): void {
    let any = false;
    for (const place of this.fields) {
      const value = fieldValue(place.element!);
      if (value !== place.seed) { place.seed = value; if (value !== ntuiInputGetValue(place.field)) this.setValue(place, value); }
      if (this.tree.showField(place, ntuiInputDisplayText(place.field))) any = true;
    }
    if (!any) return;
    this.tree.layout();
    this.changed();
  }
  // Something in the text or the caret of the field with the focus changed.
  edited(before: string): void {
    const field = this.focus;
    if (field === undefined) return;
    this.blinkAt = this.now + BLINK;
    this.goal = this.upstream = -1;
    this.changed();
    const value = ntuiInputGetValue(field.field);
    if (value !== before) this.report(field, fieldHandler(field.element!, "onInput"), "input", value);
    this.settle();
  }

  // A paste is undone on its own, apart from what was typed around it.
  paste(text: string): void {
    if (this.focus === undefined || !isText(this.focus)) return;
    ntuiInputBreakUndoGroup();
    this.insert(text);
    ntuiInputBreakUndoGroup();
  }
  // Text a person typed.
  insert(text: string): void {
    if (this.selects !== undefined && this.selects.typed(text)) return;
    const field = this.focus;
    if ((field === undefined || !isText(field)) && this.heard(text, 0)) return;
    if (field === undefined) return;
    if (!isText(field)) { if (text === " " && isControl(field)) this.click(field.node, 0, 0); return; }
    const before = ntuiInputGetValue(field.field);
    ntuiInputClearMarkedText();
    // A textarea has one kind of break; a field of one line has none, and what is pasted in it gets spaces.
    const clean = !text.includes("\n") && !text.includes("\r") ? text : isArea(field) ? text.split("\r\n").join("\n").split("\r").join("\n") : text.split("\r\n").join(" ").split("\n").join(" ").split("\r").join(" ");
    if (canEdit(field)) ntuiInputModelInsertText(roomFor(field.element!, before, clean));
    this.edited(before);
    this.selects?.wrote(before);
  }
  // Text that is still being composed.
  compose(text: string): void {
    const field = this.focus;
    if (field === undefined || !isText(field) || !canEdit(field)) return;
    const before = ntuiInputGetValue(field.field);
    ntuiInputSetMarkedText(roomFor(field.element!, before, text));
    this.edited(before);
  }
  // Text that was being composed stays.
  commit(): void { if (ntuiInputHasMarkedText()) { const text = this.marked(); this.insert(text); } }
  marked(): string {
    const from = ntuiInputMarkedAt();
    return ntuiInputDisplayText(this.focus!.field).slice(from, ntuiInputDisplayCaret());
  }
  // The shortcuts of the app. What an accent or an input method is still writing is not a key of the app.
  private heard(key: string, modifiers: number): boolean {
    if (key === "" || !isKeyHeard() || ntuiInputHasMarkedText()) return false;
    const has = (one: number): boolean => (modifiers & one) !== 0, typing = this.focus !== undefined && isText(this.focus);
    let taken = false;
    callApp(() => { taken = tellKey({ key, shift: has(MOD_SHIFT), ctrl: has(MOD_CTRL), alt: has(MOD_ALT), meta: has(MOD_META), typing }); });
    if (taken) this.settle();
    return taken;
  }
  // Returns whether the key meant something here.
  key(code: number, modifiers: number): boolean {
    if (this.selects !== undefined && this.selects.key(code)) return true;
    if (this.heard(code < FIRST_CHARACTER ? KEY_NAMES[code] ?? "" : String.fromCodePoint(code).toLowerCase(), modifiers)) return true;
    // Of the keys held with META only the arrows and the ends of a line mean something in a field.
    if (code >= FIRST_CHARACTER || ((modifiers & MOD_META) !== 0 && (code === KEY_ENTER || code === KEY_TAB || code === KEY_ESCAPE || code === KEY_BACKSPACE || code === KEY_DELETE))) return false;
    if (code === KEY_ESCAPE && this.modals.top !== undefined) return this.closeModal();
    if (code === KEY_TAB) return this.focusNext((modifiers & MOD_SHIFT) !== 0);
    const field = this.focus;
    if (field !== undefined && code === KEY_ENTER && field.element!.tagName !== "input" && !isArea(field) && (isControl(field) || isLink(field.element!))) { this.click(field.node, 0, 0); return true; }
    if (field !== undefined && this.selects !== undefined && this.selects.arrows(field, code)) return true;
    if (field === undefined || !isText(field)) return false;
    const e = field.element!, before = ntuiInputGetValue(field.field);
    if (code === KEY_ENTER && isArea(field)) {
      this.commit();
      if (canEdit(field)) this.insert("\n");
      return true;
    }
    if (code === KEY_ENTER) {
      this.commit();
      this.change(field);
      const now = this.focus?.element ?? e;
      const send = fieldHandler(now, "onSubmit"), value = ntuiInputGetValue(field.field);
      if (send !== undefined) callApp(() => send(fieldEvent("submit", value, now)));
      this.settle();
      if (!field.gone) this.enter(field);
      this.settle();
      return true;
    }
    if (code === KEY_ESCAPE) { this.setFocus(undefined, false); this.tellFocus(); this.settle(); return true; }
    if ((code === KEY_BACKSPACE || code === KEY_DELETE) && !canEdit(field)) return true;
    let what = code, held = modifiers;
    if (!isArea(field)) {
      if ((what === KEY_UP || what === KEY_DOWN) && attributeText(e, "type") === "number") return this.stepField(field, what === KEY_UP ? 1 : -1);
      if (what === KEY_UP) what = KEY_HOME; else if (what === KEY_DOWN) what = KEY_END;
    } else {
      // With META, as on a Mac: to the ends of the line, or of the text.
      if ((what === KEY_LEFT || what === KEY_RIGHT) && (held & MOD_META) !== 0) { what = what === KEY_LEFT ? KEY_HOME : KEY_END; held &= ~MOD_META; }
      else if ((what === KEY_UP || what === KEY_DOWN) && (held & MOD_META) !== 0) what = what === KEY_UP ? KEY_HOME : KEY_END;
      if (what === KEY_UP || what === KEY_DOWN) return this.lineAway(field, what === KEY_UP ? -1 : 1, (held & MOD_SHIFT) !== 0);
      if ((what === KEY_HOME || what === KEY_END) && (held & (MOD_CTRL | MOD_META)) === 0) return this.lineEdge(field, what === KEY_END, (held & MOD_SHIFT) !== 0);
    }
    if (ntuiInputModelHandleKey(what, held) === 0) return false;
    this.edited(before);
    this.selects?.wrote(before);
    return true;
  }
  // ArrowUp and ArrowDown in a number field: `input` and `change`, one after the other, as in a browser.
  stepField(field: Place, toward: number): boolean {
    if (!canEdit(field)) return true;
    const before = ntuiInputGetValue(field.field), next = stepped(field.element!, before, toward);
    if (next === before) return true;
    ntuiInputSelectAll();
    ntuiInputModelInsertText(next);
    this.edited(before);
    this.change(this.focus ?? field);
    this.settle();
    return true;
  }
  selectAll(): void { if (this.focus !== undefined && isText(this.focus)) { ntuiInputSelectAll(); this.goal = this.upstream = -1; this.changed(); } }
  undo(again: boolean): void {
    if (this.focus === undefined || !isText(this.focus) || !canEdit(this.focus)) return;
    const before = ntuiInputGetValue(this.focus.field);
    if (again) ntuiInputModelRedo(); else ntuiInputModelUndo();
    this.edited(before);
  }
  // What a copy takes. A password stays where it is.
  copy(cut: boolean): string {
    const field = this.focus;
    if (field === undefined || !isText(field) || isSecret(field)) return "";
    if (!cut || !canEdit(field)) return ntuiInputSelectedText();
    const before = ntuiInputGetValue(field.field), text = ntuiInputModelCutSelection();
    this.edited(before);
    return text;
  }
  // By `tabIndex` and then in the order of the page.
  isShown(place: Place): boolean {
    for (let n = addressOf(place.node); n !== this.root; n -= mem.readI32(n, N_UP) * NODE) if ((mem.readI32(styleOf(n), S_FLAGS) & F_NONE) !== 0) return false;
    return true;
  }
  focusNext(back: boolean): boolean {
    const stops: Place[] = [], order: number[] = [];
    for (const place of this.tree.places) {
      if (!takesFocus(place) || !this.isShown(place) || !this.modals.admits(place)) continue;
      const index = tabIndexOf(place.element!);
      if (index < 0) continue;
      const rank = index === 0 ? 100000 : index;
      let i = stops.length;
      while (i > 0 && order[i - 1]! > rank) i -= 1;
      stops.splice(i, 0, place);
      order.splice(i, 0, rank);
    }
    if (stops.length === 0) return false;
    const now = this.focus === undefined ? -1 : stops.indexOf(this.focus), next = back ? (now <= 0 ? stops.length - 1 : now - 1) : (now + 1) % stops.length, place = stops[next]!;
    this.setFocus(place, true);
    if (isText(place) && !isArea(place)) ntuiInputSelectAll();
    this.tellFocus();
    this.settle();
    return true;
  }
  // Whether the host shows a keyboard.
  get typing(): boolean { return this.focus !== undefined && isText(this.focus) && canEdit(this.focus); }
  cover(height: number): void { if (height !== this.covered) { this.covered = height; this.changed(); } }

  // In a textarea: the column the arrows up and down go by (-1: that of the caret), and the index that is the end of a line that
  // the width cut, when the caret is there and not at the start of the next one.
  goal = -1;
  upstream = -1;
  // The line of a textarea that has an index: its paragraph, the node of it and its lines.
  spot(field: Place, value: string, index: number): Spot {
    const parts = paragraphsOf(value);
    let k = 0, from = 0;
    while (k < parts.length - 1 && index > from + parts[k]!.length) { from += parts[k]!.length + 1; k += 1; }
    const node = addressOf(field.node) + (1 + k) * NODE, lines = linesOf(node, parts[k]!, from);
    let i = lines.length - 1;
    while (i > 0 && (lines[i]!.start > index || (lines[i]!.start === index && this.upstream === index))) i -= 1;
    return { k, from, node, paragraph: parts[k]!, lines, i };
  }
  lineAway(field: Place, way: number, extend: boolean): boolean {
    const value = ntuiInputDisplayText(field.field), caret = ntuiInputDisplayCaret(), now = this.spot(field, value, caret);
    const goal = this.goal >= 0 ? this.goal : across(field, now.node, now.paragraph, now.from, now.lines[now.i]!, caret);
    let there = now, i = now.i + way;
    if (i < 0 && now.k > 0) { there = this.spot(field, value, now.from - 1); i = there.lines.length - 1; }
    else if (i >= now.lines.length && now.from + now.paragraph.length < value.length) { there = this.spot(field, value, now.from + now.paragraph.length + 1); i = 0; }
    const line = i < 0 ? undefined : there.lines[i];
    // Above the first line is the start of the text, and below the last one is its end.
    const index = line === undefined ? (way < 0 ? 0 : value.length) : closest(field, there.node, there.paragraph, there.from, line, goal);
    this.putIndex(index, extend, line !== undefined && line.soft && index === line.end ? index : -1);
    this.goal = goal;
    return true;
  }
  lineEdge(field: Place, end: boolean, extend: boolean): boolean {
    const spot = this.spot(field, ntuiInputDisplayText(field.field), ntuiInputDisplayCaret()), line = spot.lines[spot.i]!;
    this.putIndex(end ? line.end : line.start, extend, end && line.soft ? line.end : -1);
    return true;
  }
  putIndex(index: number, extend: boolean, upstream: number): void {
    if (extend) ntuiInputSetRange(ntuiInputAnchor(), index); else ntuiInputSetCaret(index);
    this.caretMoved(upstream);
  }
  // The host, a key or a touch put the caret in another place.
  caretMoved(upstream = -1): void {
    this.upstream = upstream;
    this.goal = -1;
    this.blinkAt = this.now + BLINK;
    this.changed();
  }
  // The index of a textarea at a point of the page, and whether it is the end of a line that the width cut.
  indexAt(field: Place, left: number, x: number, y: number): [number, number] {
    const value = ntuiInputDisplayText(field.field), parts = paragraphsOf(value), n = addressOf(field.node);
    const py = y * PX + panned - pagePosition(this.root, n, N_Y) + this.scrolledDown(field);
    let k = 0, from = 0;
    while (k < parts.length - 1 && py >= mem.readI32(n + (2 + k) * NODE, N_Y)) { from += parts[k]!.length + 1; k += 1; }
    const node = n + (1 + k) * NODE, lines = linesOf(node, parts[k]!, from), inside = py - mem.readI32(node, N_Y);
    let i = 0;
    while (i < lines.length - 1 && inside >= lines[i + 1]!.top) i += 1;
    const line = lines[i]!, index = closest(field, node, parts[k]!, from, line, x * PX - left);
    return [index, line.soft && index === line.end ? index : -1];
  }
  scrolledAcross(place: Place): number {
    let sum = 0;
    for (let p: Place | undefined = place; p !== undefined; p = this.above(p)) sum += p.x;
    return sum + this.tree.places[0]!.x;
  }
  scrolledDown(place: Place): number {
    let sum = 0;
    for (let p: Place | undefined = place; p !== undefined; p = this.above(p)) sum += p.y;
    return sum + this.tree.places[0]!.y;
  }
  // Puts the caret at the letter closest to `x`, or chooses the word there.
  putCaret(field: Place, node: number, left: number, x: number, y: number, word: boolean, stretch: boolean): void {
    const value = ntuiInputDisplayText(field.field), from = node === field.node ? left + mem.readI32(addressOf(field.node + 1), N_X) - field.x : left;
    let index = 0, upstream = -1;
    if (isArea(field)) [index, upstream] = this.indexAt(field, from, x, y);
    else index = closest(field, addressOf(field.node), value, 0, { start: 0, end: value.length, soft: false, x: 0, top: 0, width: 0, height: 0 }, x * PX - from);
    if (word) ntuiInputSelectWordAt(index); else if (stretch) ntuiInputSetRange(ntuiInputAnchor(), index); else ntuiInputSetCaret(index);
    this.caretMoved(upstream);
  }
  // Before the page is painted: where the caret is, and the field and the window scrolled to show it.
  showCaret(): void {
    const field = this.focus, composing = ntuiInputHasMarkedText();
    startEditing(composing);
    if (field === undefined || !isText(field)) { setPan(0); return; }
    const n = addressOf(field.node), from = composing ? ntuiInputMarkedAt() : ntuiInputSelectionStart(), to = composing ? ntuiInputDisplayCaret() : ntuiInputSelectionEnd();
    const shows = ntuiInputCaretOn() && (composing || from === to);
    let low = mem.readI32(n, N_H);
    if (isArea(field)) low = this.showAreaCaret(field, from, to, shows);
    else {
      const s = styleOf(n), value = ntuiInputDisplayText(field.field), caret = wide(field, n, value.slice(0, ntuiInputDisplayCaret()));
      const view = mem.readI32(n, N_W) - resolveFixed(mem.readI32(s, S_IL)) - resolveFixed(mem.readI32(s, S_IR));
      let x = field.x;
      if (caret + PX > x + view) x = caret + PX - view;
      if (caret < x) x = caret;
      this.tree.scrollTo(field, x, 0);
      addEditing(n + NODE, 0, -1, wide(field, n, value.slice(0, from)), wide(field, n, value.slice(0, to)), shows ? caret : -1);
    }
    if (this.covered === 0) { setPan(0); return; }
    let bottom = pagePosition(this.root, n, N_Y) + low + 16 * PX - this.tree.places[0]!.y;
    for (let p = this.above(field); p !== undefined; p = this.above(p)) bottom -= p.y;
    setPan(Math.max(0, Math.min(this.covered * PX, bottom - (this.height - this.covered) * PX)));
  }
  // What the caret of a textarea was last brought into sight for: a person who scrolls away from it is left where they are.
  seenField: Place | undefined = undefined;
  seenValue = "";
  seenCaret = -1;
  seenSize = 0;
  // Returns how far down the field the line of the caret goes, as seen.
  showAreaCaret(field: Place, from: number, to: number, shows: boolean): number {
    const n = addressOf(field.node), s = styleOf(n), value = ntuiInputDisplayText(field.field), caret = ntuiInputDisplayCaret(), now = this.spot(field, value, caret);
    const line = now.lines[now.i]!, top = mem.readI32(now.node, N_Y) + line.top, bottom = top + line.height, height = mem.readI32(n, N_H), size = mem.readI32(n, N_W) * 65536 + height;
    if (this.seenField !== field || this.seenCaret !== caret || this.seenValue !== value || this.seenSize !== size) {
      this.seenField = field; this.seenCaret = caret; this.seenValue = value; this.seenSize = size;
      const above = resolveFixed(mem.readI32(s, S_IT)), below = resolveFixed(mem.readI32(s, S_IB));
      let y = field.y;
      if (bottom + below - height > y) y = bottom + below - height;
      if (top - above < y) y = Math.max(0, top - above);
      this.tree.scrollTo(field, 0, y);
    }
    const parts = paragraphsOf(value);
    let start = 0;
    for (let k = 0; k < parts.length; k++) {
      const node = n + (1 + k) * NODE, end = start + parts[k]!.length, at = mem.readI32(node, N_Y);
      // Only the paragraphs in sight that have something to show: what is chosen, or the caret.
      const chosen = from < to && from <= end && to > start;
      if ((chosen || (shows && k === now.k)) && at + mem.readI32(node, N_H) >= field.y && at <= field.y + height) {
        const lines = k === now.k ? now.lines : linesOf(node, parts[k]!, start);
        for (let i = 0; i < lines.length; i++) {
          const one = lines[i]!, a = Math.max(from, one.start), b = Math.min(to, one.end), here = shows && k === now.k && i === now.i;
          // A break that is chosen shows as a space after its line.
          const broken = chosen && i === lines.length - 1 && to > end;
          const left = chosen && (b > a || broken) ? across(field, node, parts[k]!, start, one, Math.min(a, one.end)) : 0;
          const right = chosen && b > a ? across(field, node, parts[k]!, start, one, b) : left;
          const caretAt = here ? across(field, node, parts[k]!, start, one, caret) : -1;
          const until = broken ? right + wide(field, node, " ") : right;
          if (until > left || caretAt >= 0) addEditing(node, one.top, one.height, left, until, caretAt);
        }
      }
      start = end + 1;
    }
    return bottom - field.y;
  }
}

let names = 0;
interface Spot { k: number; from: number; node: number; paragraph: string; lines: Line[]; i: number }
function transitionHandler(p: UIProps, code: number): UIProps["onTransitionRun"] {
  return code === E_RUN ? p.onTransitionRun : code === E_START ? p.onTransitionStart : code === E_END ? p.onTransitionEnd : p.onTransitionCancel;
}
function animationHandler(p: UIProps, code: number): UIProps["onAnimationStart"] {
  return code === E_ANIMATION ? p.onAnimationStart : code === E_ITERATION ? p.onAnimationIteration : p.onAnimationEnd;
}
export function isArea(place: Place): boolean { return place.element !== undefined && place.element.tagName === "textarea"; }
export function isText(place: Place): boolean { return place.kind === P_ELEMENT && place.element !== undefined && (place.element.tagName === "textarea" || (place.element.tagName === "input" && controlKind(place.element) === 0 && (segmented === undefined || !segmented(place.element)))); }
// An input that is written part by part, as a date is: it takes the focus and is not a text field (`dates.ts`).
let segmented: ((e: UIElement) => boolean) | undefined;
let partOfSegmented: ((tag: string) => boolean) | undefined;
export function setSegmented(is: (e: UIElement) => boolean, part: (tag: string) => boolean): void { segmented = is; partOfSegmented = part; }
// A button sends the form it is in unless it says that it is of another type.
function sends(e: UIElement): boolean { if (e.tagName !== "button") return false; const type = attributeText(e, "type"); return type !== "button" && type !== "reset"; }
export function isSecret(place: Place): boolean { return place.element !== undefined && attributeText(place.element, "type") === "password"; }
// By its own `disabled` or by that of a <fieldset> around it.
function isOff(place: Place): boolean { return ((place.inside.node.stateBits ?? 0) & SELECTOR_STATE_DISABLED) !== 0; }
export function canEdit(place: Place): boolean { return place.element !== undefined && !attributeOn(place.element, "readOnly") && !isOff(place); }
function takesFocus(place: Place): boolean { return place.kind === P_ELEMENT && place.element !== undefined && !isOff(place) && (place.element.tagName === "input" || place.element.tagName === "textarea" || place.element.tagName === "select" || isLink(place.element) || isHead(place.inside.node) || asksFocus(place) || (place.element.tagName === "button" && attributeOn(place.element, "autoFocus"))); }
// Says `tabIndex`.
function asksFocus(place: Place): boolean { return ((place.inside.node.stateBits ?? 0) & SELECTOR_STATE_TAKES_FOCUS) !== 0; }
// What the space presses. A click on it is its own, and gives the focus to nothing around it.
function isControl(place: Place): boolean { const tag = place.element?.tagName; return tag === "button" || tag === "input" || tag === "textarea" || tag === "select" || (tag === "summary" && isHead(place.inside.node)); }
function tabIndexOf(e: UIElement): number { const index = parseInt(attributeText(e, "tabIndex"), 10); return index === index ? index : 0; }
// Every handler of the app runs in here. The signals it sets are told to who listens to them after it, all at once. What it throws goes
// to the log, and the page goes on with what was done until then, like in a browser.
let logError = (text: string): void => console.error(text);
export function setErrorLog(log: (text: string) => void): void { logError = log; }
// Where a link goes. The pages are of the app and the rest is of the system, so the program says it (`ts-native-ui-app`).
let followLink = (address: string): void => { throw new Error("nothing here opens " + address); };
export function setLinks(follow: (address: string) => void): void { followLink = follow; }
function callApp(run: () => unknown): void {
  try { runReactiveTransaction(run); } catch (error) { sayError("uncaught " + errorText(error), error, "event", ""); }
}
// To the log, and to who asked for it with `onError`. That one may fail too, and it goes no further than the log.
function sayError(text: string, error: unknown, during: UIErrorPlace, at: string): void {
  logError(text);
  try { runReactiveTransaction(() => tellError(error, during, at)); } catch (failure) { logError("uncaught (in onError) " + errorText(failure)); }
}
function errorText(error: unknown): string { return error instanceof Error ? error.name + ": " + error.message : String(error); }
// A promise of the app failed and nothing handled it: the same log, and the page goes on too. `place` is where the app wrote it, "" when it did not.
export function logRejection(error: unknown, place: string): void {
  sayError("uncaught (in promise) " + errorText(error) + (place === "" ? "" : ", at " + place), error, "promise", place);
}
// And a timer of the app: the others go on.
export function logTimerError(error: unknown): void { sayError("uncaught (in a timer) " + errorText(error), error, "timer", ""); }
// The drawing of the page. The caller ends the program after this.
export function logFrameError(error: unknown): void { sayError("uncaught: " + errorText(error), error, "frame", ""); }
function tell(e: UIElement, handler: UIEventHandler | undefined, type: UIPointerEvent["type"]): void {
  if (handler !== undefined) callApp(() => handler({ type, x: 0, y: 0, target: e, currentTarget: e }));
}
// The value one step up or down, as `stepUp()` of HTML: in whole steps from `min` (or zero), never past `min` or `max`.
function stepped(e: UIElement, value: string, toward: number): string {
  const least = attributeText(e, "min"), said = numberIn(attributeText(e, "step"), 1), step = said > 0 ? said : 1;
  const base = numberIn(least, 0), now = numberIn(value, 0), steps = (now - base) / step;
  let next = base + (toward > 0 ? Math.floor(steps + 1e-9) + 1 : Math.ceil(steps - 1e-9) - 1) * step;
  const top = numberIn(attributeText(e, "max"), Infinity), bottom = numberIn(least, -Infinity);
  if (next > top) next = base + Math.floor((top - base) / step + 1e-9) * step;
  if (next < bottom) next = bottom;
  // A value already past an end stays.
  return (next - now) * toward > 0 ? String(Math.round(next * 1e10) / 1e10) : value;
}
// The part of a text that still fits in a field, by `maxlength`: letters outside the first 65,536 count twice, like in a browser.
function roomFor(e: UIElement, value: string, text: string): string {
  const most = parseInt(attributeText(e, "maxLength"), 10);
  if (!(most >= 0)) return text;
  let room = most - (unitsOf(value) - unitsOf(value.slice(ntuiInputSelectionStart(), ntuiInputSelectionEnd()))), out = "";
  for (const letter of text) {
    room -= unitsOf(letter);
    if (room < 0) break;
    out += letter;
  }
  return out;
}
// Such a letter takes 4 bytes, or two halves where strings are made of those.
function unitsOf(text: string): number { let n = 0; for (const letter of text) n += letter.length === 4 || (letter.charCodeAt(0) & 0xfc00) === 0xd800 ? 2 : 1; return n; }
