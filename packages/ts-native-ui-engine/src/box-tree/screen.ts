// A window with a page in it, for any host: takes what the person does and the time, tells the app, and says what to draw.
import "native:string";
import { console } from "native:console";
import { mem } from "native:mem";
import {
  SELECTOR_STATE_ACTIVE, SELECTOR_STATE_CHECKED, SELECTOR_STATE_DISABLED, SELECTOR_STATE_FOCUS, SELECTOR_STATE_FOCUS_VISIBLE, SELECTOR_STATE_FOCUS_WITHIN, SELECTOR_STATE_HOVER, SELECTOR_STATE_OPEN, SELECTOR_STATE_TAKES_FOCUS, type Stylesheet,
} from "@meedwire/ts-native-ui-css";
import {
  attributeOn, attributeText, checkedHandler, controlKind, fieldHandler, runReactiveTransaction, type UICheckedTarget, type UIElement, type UIEventHandler, type UINode, type UIPointerEvent, type UIProps,
} from "@meedwire/ts-native-ui";
import {
  ntuiInputAnchor, ntuiInputBreakUndoGroup, ntuiInputCaret, ntuiInputCaretOn, ntuiInputClearMarkedText, ntuiInputBlinkTick, ntuiInputDisplayCaret, ntuiInputDisplayText, ntuiInputGetValue, ntuiInputHasMarkedText, ntuiInputHasValue, ntuiInputCount, ntuiInputMarkedAt,
  ntuiInputModelForget, ntuiInputModelBlur, ntuiInputModelCutSelection, ntuiInputModelFocus, ntuiInputModelHandleKey, ntuiInputModelInsertText, ntuiInputModelRedo, ntuiInputModelSetValue, ntuiInputModelUndo, ntuiInputSelectAll,
  ntuiInputSelectedText, ntuiInputSelectionEnd, ntuiInputSelectionStart, ntuiInputSelectWordAt, ntuiInputSetCaret, ntuiInputSetMarkedText, ntuiInputSetRange,
} from "../input/text-editing.ts";
import { isMadeName, loadSheet } from "./cascade";
import { isHead } from "./gauge";
import { checkedOf, fieldShows, fieldValue, isControlled, isLink, looksFull, openOf } from "./compose";
import { SLOWEST, Speed, throwLength, throwPart, throwTime } from "./momentum";
import { nodeAt, paintPage, setEditing, setPan, setScroll, touchedX } from "./paint";
import { pagePosition } from "./out-of-flow";
import { PageScrolls } from "./page-scroll";
import { scrollRoom, pageRoom, snapPoint, snaps, startsAtEnd } from "./scroll";
import { pictures } from "./pictures";
import { StyleBook } from "./styles";
import { E_ANIMATION, E_END, E_ITERATION, E_RUN, E_START } from "./transitions";
import { F_NONE, F_PAN_X, F_PAN_Y, N_H, N_SPAN, N_UP, N_W, N_X, N_Y, NODE, PX, S_FILL, S_FLAGS, S_IL, S_IR, resolveFixed, styleOf } from "./tables";
import { TEXT, T_LETTERS, T_WIDTH, measureText, newText, textLength, textTable } from "./text";
import { P_ELEMENT, P_PAGE, Tree, addressOf, type Place } from "./tree";

// What a pointer does, and the keys, by the numbers of `text-editing.ts`.
export const POINTER_DOWN = 0, POINTER_MOVE = 1, POINTER_UP = 2, POINTER_CANCEL = 3;
export const KEY_BACKSPACE = 1, KEY_DELETE = 2, KEY_ENTER = 7, KEY_TAB = 8, KEY_ESCAPE = 9, MOD_SHIFT = 1;

function overWhite(color: number): number {
  const a = color >>> 24, left = 255 - a, part = (at: number): number => Math.round((((color >> at) & 255) * a + 255 * left) / 255) << at;
  return (255 << 24) | part(16) | part(8) | part(0);
}

// A finger that moves less than this, in px, is a touch. How long, in ms, it is held before what is below looks pressed, when it could
// still be the start of a scroll, and how long a short touch shows.
const SLOP = 8, PRESS_AFTER = 80, PRESS_SHOWS = 64, BLINK = 500, TWICE = 300;
// How long a wheel is still before its scroll goes to where it comes to rest, how long that takes, and an instant that already came.
const QUIET = 120, GLIDE = 250, NOW = -1;
const NEVER = Infinity;
// How long, in ms, the scroll bars show after the last move, and how long they take to go away.
const BARS_STAY = 600, BARS_FADE = 300;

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
  // What goes on after it: how far, since when, for how long.
  thrown = 0;
  thrownAt = 0;
  thrownFor = 0;
  hoverX = -1;
  hoverY = -1;

  focus: Place | undefined = undefined;
  // The one the app was told about.
  told: Place | undefined = undefined;
  valueBefore = "";
  // The fields a person was in, while they are there.
  fields: Place[] = [];
  blinkAt = NEVER;
  selecting = false;
  lastClick = -NEVER;
  clicks = 0;
  // px of the window a keyboard covers.
  covered = 0;
  scrolledPlaces: Place[] = [];
  scrolledFrom: number[] = [];
  // The layout that those that want to know their size were told of.
  sizedAt = -1;
  pages = new PageScrolls();

  constructor(app: UINode, sheet: Stylesheet, width: number, height: number, scale: number) {
    this.sheet = sheet;
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.tree = new Tree(this.bookFor(width, height), width, height);
    this.tree.composer.density = scale;
    this.tree.onCarry = (from: Place, to: Place): void => this.follow(from, to);
    this.root = this.tree.mount(app);
  }
  bookFor(width: number, height: number): StyleBook { return new StyleBook(loadSheet(this.sheet, width, height), { width, height, rootFontSize: 16, time: 0 }); }
  resize(width: number, height: number, scale: number): void {
    if (width === this.width && height === this.height && scale === this.scale) return;
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.tree.composer.density = scale;
    this.again();
  }
  // Composes everything again.
  again(): void {
    this.tree.resize(this.bookFor(this.width, this.height), this.width, this.height);
    this.root = this.tree.root;
    this.changed();
  }
  // Everything that has to be on the screen before it is drawn again.
  changed(): void { this.dirty = true; this.wake = 0; }
  follow(from: Place, to: Place): void {
    if (this.pressed === from) this.pressed = to;
    if (this.moving === from) this.moving = to;
    if (this.focus === from) this.focus = to;
    if (this.told === from) this.told = to;
    if (this.uneasy === from) this.uneasy = to;
    if (this.tree.grabbed === from) this.tree.grabbed = to;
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
  // Returns when they change again.
  fadeBars(now: number): number {
    let next = NEVER;
    for (let i = this.barred.length - 1; i >= 0; i--) {
      const place = this.barred[i]!, held = place === this.moving;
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
    return paintPage(this.root, this.width * PX, this.height * PX, this.scale, out, room);
  }
  // The color, as in S_FILL and with nothing behind it, that is all around the contents: of the outermost box that covers the page and has one.
  // The window has it where the page does not reach, as behind the bars of the system.
  get backdrop(): number {
    // A box covers the page when it reaches its last pixel. A screen of 376.6 px has no box of just that size.
    const near = PX / 2 / this.scale, wide = this.width * PX - near, tall = this.height * PX - near, end = this.root + mem.readI32(this.root, N_SPAN) * NODE;
    for (let n = this.root + NODE; n < end; n += NODE) {
      if (mem.readI32(n, N_W) < wide || mem.readI32(n, N_H) < tall) break;
      const fill = mem.readI32(styleOf(n), S_FILL);
      if (fill >>> 24 !== 0) return overWhite(fill);
    }
    return -1;
  }
  // What the signals that changed ask for.
  settle(): void {
    for (let round = 0; round < 4; round++) {
      this.leavePage();
      if (this.tree.update()) this.dirty = true;
      if (this.pages.arrive(this.tree)) this.sent = this.dirty = true;
      this.dropGone();
      const eager = this.tree.eager;
      this.tree.eager = undefined;
      if (eager !== undefined && !eager.gone && this.focus === undefined && takesFocus(eager)) { this.setFocus(eager, true); this.tellFocus(); }
      this.findNamed();
      this.syncFocused();
      if (eager === undefined) return;
    }
  }
  dropGone(): void {
    if (this.pressed?.gone) this.pressed = undefined;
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
  at(x: number, y: number): number { return nodeAt(this.root, Math.floor(x * PX), Math.floor(y * PX), this.scale); }
  // Whether what is at a point in px is a component of the system: what happens there is for it.
  nativeAt(x: number, y: number): boolean { return this.tree.natives.length > 0 && this.tree.placeOf(this.at(x, y))?.native !== undefined; }
  // The element with a place that holds a node, itself included. A box that an element makes is the element itself.
  holderOf(node: number): Place | undefined {
    for (let n = node; n > 0;) {
      const place = this.tree.placeOf(n), up = mem.readI32(addressOf(n), N_UP);
      if (place !== undefined && (place.element === undefined || !isMadeName(place.element.tagName))) return place;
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
    if (what === POINTER_DOWN) { if (this.finger < 0) this.down(id, x, y, now, mouse); return; }
    if (this.finger !== id) { if (this.finger < 0 && mouse && what === POINTER_MOVE) this.hover(x, y); return; }
    if (what === POINTER_MOVE) this.drag(x, y, now);
    else if (what === POINTER_UP) {
      this.up(x, y, now);
      // A press that ended as no click (the mouse chose words, or left) gave the focus too.
      if (this.told !== this.focus) { this.tellFocus(); this.settle(); }
    }
    else this.cancel();
  }
  down(id: number, x: number, y: number, now: number, mouse: boolean): void {
    this.finger = id;
    this.mouse = mouse;
    this.downX = x;
    this.downY = y;
    this.x = x;
    this.y = y;
    this.stopped = this.moving !== undefined && this.thrownFor > 0;
    this.strayed = false;
    this.uneasy = this.stopped ? this.moving : undefined;
    this.snapAt = NEVER;
    this.stop();
    this.speed.clear();
    this.speed.add(now, x, y);
    const node = this.at(x, y), left = touchedX, holder = this.holderOf(node);
    this.pressed = holder === undefined ? undefined : this.hold(holder);
    if (this.stopped) return;
    if (mouse) {
      this.clicks = now - this.lastClick < TWICE ? this.clicks + 1 : 1;
      this.lastClick = now;
      const field = this.fieldAt(node);
      this.focusFrom(field);
      if (field !== undefined && isText(field)) { this.putCaret(field, node, left, x, this.clicks > 1, false); this.selecting = true; }
      this.light(SELECTOR_STATE_ACTIVE, node);
    } else if (holder !== undefined) { this.pressAt = now + PRESS_AFTER; this.wake = Math.min(this.wake, this.pressAt); }
  }
  drag(x: number, y: number, now: number): void {
    this.x = x;
    this.y = y;
    this.speed.add(now, x, y);
    if (this.moving !== undefined) { this.changed(); return; }
    if (this.mouse) {
      if (!this.selecting || this.focus === undefined) return;
      const text = addressOf(this.focus.node + 1), left = pagePosition(this.root, text, N_X) - this.scrolledAcross(this.focus);
      this.putCaret(this.focus, this.focus.node + 1, left, x, false, true);
      return;
    }
    const dx = x - this.downX, dy = y - this.downY, across = Math.abs(dx) > Math.abs(dy), far = across ? dx : dy;
    if (!this.strayed && Math.hypot(dx, dy) > SLOP) { this.strayed = true; this.pressAt = NEVER; this.light(SELECTOR_STATE_ACTIVE, 0); }
    if (Math.abs(far) <= SLOP || this.pressed === undefined) return;
    const place = this.scrollerFrom(this.pressed, across, far);
    if (place === undefined) return;
    this.take(place, across, far > 0 ? SLOP : -SLOP);
    this.changed();
  }
  // The nearest box around a place that can move the way a finger goes, or the page.
  scrollerFrom(from: Place, across: boolean, way: number): Place | undefined {
    for (let place: Place | undefined = from; place !== undefined; place = this.above(place)) if (this.canMove(place, across, way)) return place;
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
    const pressed = this.pressed, moving = this.moving;
    this.pressed = undefined;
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
    const node = this.at(x, y), left = touchedX;
    // Beside everything: only the focus goes away.
    if (pressed === undefined && node === 0 && !this.stopped) { this.click(0, x, y); return; }
    if (this.stopped || pressed === undefined || pressed.gone) return;
    if (node < pressed.node || node >= pressed.node + mem.readI32(addressOf(pressed.node), N_SPAN)) return;
    if (!this.mouse) {
      const field = this.fieldAt(node), again = field !== undefined && field === this.focus;
      this.clicks = again && now - this.lastClick < TWICE ? 2 : 1;
      this.lastClick = now;
      this.focusFrom(field);
      if (field !== undefined && isText(field)) this.putCaret(field, node, left, x, this.clicks > 1, false);
    }
    this.click(node, x, y);
  }
  cancel(): void {
    this.finger = -1;
    this.selecting = false;
    this.pressed = undefined;
    this.pressAt = NEVER;
    if (this.moving !== undefined) this.changed();
    this.stop();
    this.light(SELECTOR_STATE_ACTIVE, 0);
  }
  hover(x: number, y: number): void {
    this.hoverX = x;
    this.hoverY = y;
    this.light(SELECTOR_STATE_HOVER, x < 0 ? 0 : this.at(x, y));
  }
  // A wheel or two fingers on a trackpad: what is below the pointer goes `dx` and `dy` px further.
  wheel(x: number, y: number, dx: number, dy: number): void {
    this.stop();
    const from = this.holderOf(this.at(x, y)) ?? this.tree.places[0]!;
    for (const across of [true, false]) {
      const by = across ? dx : dy;
      if (by === 0) continue;
      const place = this.scrollerFrom(from, across, -by);
      if (place === undefined) continue;
      this.noteScroll(place);
      this.goTo(place, across, (across ? place.x : place.y) + by * PX);
      if (place.kind !== P_ELEMENT || !snaps(addressOf(place.node), across ? N_X : N_Y)) continue;
      this.uneasy = this.hold(place);
      this.tree.grabbed = place;
      this.across = across;
      this.snapAt = NOW;
    }
    if (this.hoverX >= 0) this.hover(x, y);
  }

  // Moves what the finger holds or threw. Returns whether it goes on by itself.
  move(now: number): boolean {
    const place = this.moving;
    if (place === undefined) return false;
    const flying = this.thrownFor > 0, part = flying ? (now - this.thrownAt) / this.thrownFor : 0;
    const wanted = Math.round(flying ? this.base + this.thrown * throwPart(part) : this.base + (this.grip - (this.across ? this.x : this.y)) * PX);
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
    const scrolled = this.pages.leave(this.tree);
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
      const bar = this.barred.indexOf(place);
      if (bar >= 0) this.barredAt[bar] = NOW; else { this.barred.push(this.hold(place)); this.barredAt.push(NOW); }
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
    if (node === 0) this.focusFrom(undefined);
    const target = this.holderOf(node)?.element;
    for (let place = this.holderOf(node); place !== undefined && target !== undefined; place = this.above(place)) {
      const e = place.element;
      if (e === undefined) continue;
      const kind = e.tagName === "input" || e.tagName === "label" ? controlKind(e) : 0, onPress = e.props.onPress, onClick = e.props.onClick;
      const control = kind === 3 ? this.controlOf(place, e) : undefined, form = sends(e) ? this.formOf(place) : undefined, details = place.kind === P_ELEMENT && isHead(place.inside.node) ? this.tree.placeOf(place.node - mem.readI32(addressOf(place.node), N_UP)) : undefined;
      if (kind !== 1 && kind !== 2 && control === undefined && form === undefined && onPress === undefined && onClick === undefined && details === undefined && !isLink(e)) continue;
      if (isOff(place)) break;
      if (kind === 1 || kind === 2) this.toggle(place, e);
      else if (control !== undefined) {
        const own = control.element!;
        if (isText(control)) { if (node < control.node || node >= control.node + mem.readI32(addressOf(control.node), N_SPAN)) this.focusFrom(isOff(control) ? undefined : control); }
        else if (!isOff(control)) { this.toggle(control, own); this.setFocus(control, false); }
      }
      if (onPress !== undefined) callApp(() => onPress({ type: "press", x, y, target, currentTarget: e }));
      else if (onClick !== undefined) callApp(() => onClick({ type: "click", x, y, target, currentTarget: e }));
      if (isLink(e)) callApp(() => followLink(attributeText(e, "href")));
      if (details !== undefined) this.unfold(details);
      if (form !== undefined) tell(form, form.props.onSubmit, "submit", undefined);
      break;
    }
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
      if (place.kind !== P_ELEMENT || e === undefined || (!sends(e) && !isText(place)) || this.formOf(place) !== form) continue;
      if (sends(e)) return this.click(place.node, 0, 0);
      fields++;
    }
    if (fields === 1) tell(form, form.props.onSubmit, "submit", undefined);
  }
  controlOf(label: Place, e: UIElement): Place | undefined {
    const name = attributeText(e, "htmlFor"), end = label.node + mem.readI32(addressOf(label.node), N_SPAN);
    for (const place of this.tree.places) {
      const other = place.element;
      if (place.kind !== P_ELEMENT || other === undefined || other.tagName !== "input") continue;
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
    for (let place = this.holderOf(node); place !== undefined; place = this.above(place)) if (isText(place) || asksFocus(place) || isControl(place)) return !isOff(place) && (isText(place) || asksFocus(place)) ? place : undefined;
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
    if (old !== undefined && old.element !== undefined) tell(old.element, old.element.props.onBlur, "blur", undefined);
    if (place !== undefined && place.element !== undefined) tell(place.element, place.element.props.onFocus, "focus", undefined);
  }
  // The value is another than when the person came in.
  change(field: Place): void {
    const e = field.element!, value = ntuiInputGetValue(field.field);
    if (value === this.valueBefore) return;
    this.valueBefore = value;
    this.report(field, fieldHandler(e, "onChange"), "change", value);
  }
  // Tells the app about a value. A field whose value the app gives shows what the app says after that.
  report(field: Place, handler: UIEventHandler | undefined, type: "input" | "change", value: string): void {
    if (handler === undefined) return;
    tell(field.element!, handler, type, value);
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
    this.changed();
    const value = ntuiInputGetValue(field.field);
    if (value !== before) this.report(field, fieldHandler(field.element!, "onInput"), "input", value);
    this.settle();
  }

  // A paste is undone on its own, apart from what was typed around it.
  paste(text: string): void {
    ntuiInputBreakUndoGroup();
    this.insert(text);
    ntuiInputBreakUndoGroup();
  }
  // Text a person typed.
  insert(text: string): void {
    const field = this.focus;
    if (field === undefined) return;
    if (!isText(field)) { if (text === " " && isControl(field)) this.click(field.node, 0, 0); return; }
    const before = ntuiInputGetValue(field.field);
    ntuiInputClearMarkedText();
    if (canEdit(field)) ntuiInputModelInsertText(roomFor(field.element!, before, text));
    this.edited(before);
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
  // Returns whether the key meant something here.
  key(code: number, modifiers: number): boolean {
    if (code === KEY_TAB) return this.focusNext((modifiers & MOD_SHIFT) !== 0);
    const field = this.focus;
    if (field !== undefined && code === KEY_ENTER && field.element!.tagName !== "input" && (isControl(field) || isLink(field.element!))) { this.click(field.node, 0, 0); return true; }
    if (field === undefined || !isText(field)) return false;
    const e = field.element!, before = ntuiInputGetValue(field.field);
    if (code === KEY_ENTER) {
      this.commit();
      this.change(field);
      const now = this.focus?.element ?? e;
      tell(now, now.props.onSubmit, "submit", ntuiInputGetValue(field.field));
      this.settle();
      if (!field.gone) this.enter(field);
      this.settle();
      return true;
    }
    if (code === KEY_ESCAPE) { this.setFocus(undefined, false); this.tellFocus(); this.settle(); return true; }
    if ((code === KEY_BACKSPACE || code === KEY_DELETE) && !canEdit(field)) return true;
    if (ntuiInputModelHandleKey(code, modifiers) === 0) return false;
    this.edited(before);
    return true;
  }
  selectAll(): void { if (this.focus !== undefined && isText(this.focus)) { ntuiInputSelectAll(); this.changed(); } }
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
      if (!takesFocus(place) || !this.isShown(place)) continue;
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
    if (isText(place)) ntuiInputSelectAll();
    this.tellFocus();
    this.settle();
    return true;
  }
  // Whether the host shows a keyboard.
  get typing(): boolean { return this.focus !== undefined && isText(this.focus) && canEdit(this.focus); }
  cover(height: number): void { if (height !== this.covered) { this.covered = height; this.changed(); } }

  // How far, in units, the text of a field goes up to a part of it.
  wide(field: Place, text: string): number {
    const own = field.inside.style, style = styleOf(addressOf(field.node)), e = field.element!;
    if (text.length === 0) return 0;
    if (ruler === 0) ruler = newText();
    measureText(ruler, fieldShows(e, text).text, own.face, own.white);
    const at = textTable + ruler * TEXT;
    return textLength(mem.readI32(at, T_WIDTH), mem.readI32(at, T_LETTERS), style);
  }
  scrolledAcross(place: Place): number {
    let sum = 0;
    for (let p: Place | undefined = place; p !== undefined; p = this.above(p)) sum += p.x;
    return sum + this.tree.places[0]!.x;
  }
  // Puts the caret at the letter closest to `x`, or chooses the word there.
  putCaret(field: Place, node: number, left: number, x: number, word: boolean, stretch: boolean): void {
    const value = ntuiInputDisplayText(field.field), from = node === field.node ? left + mem.readI32(addressOf(field.node + 1), N_X) - field.x : left, wanted = x * PX - from;
    let at = 0, near = Math.abs(wanted), index = 0;
    for (const letter of value) {
      at += letter.length;
      const away = Math.abs(this.wide(field, value.slice(0, at)) - wanted);
      if (away > near) break;
      near = away;
      index = at;
    }
    if (word) ntuiInputSelectWordAt(index); else if (stretch) ntuiInputSetRange(ntuiInputAnchor(), index); else ntuiInputSetCaret(index);
    this.blinkAt = this.now + BLINK;
    this.changed();
  }
  // Before the page is painted: where the caret is, and the field and the window scrolled to show it.
  showCaret(): void {
    const field = this.focus;
    if (field === undefined || !isText(field)) { setEditing(0, -1, 0, 0, false); setPan(0); return; }
    const n = addressOf(field.node), s = styleOf(n), value = ntuiInputDisplayText(field.field), caret = this.wide(field, value.slice(0, ntuiInputDisplayCaret()));
    const view = mem.readI32(n, N_W) - resolveFixed(mem.readI32(s, S_IL)) - resolveFixed(mem.readI32(s, S_IR));
    let x = field.x;
    if (caret + PX > x + view) x = caret + PX - view;
    if (caret < x) x = caret;
    this.tree.scrollTo(field, x, 0);
    const composing = ntuiInputHasMarkedText(), from = composing ? ntuiInputMarkedAt() : ntuiInputSelectionStart(), to = composing ? ntuiInputDisplayCaret() : ntuiInputSelectionEnd();
    setEditing(n + NODE, ntuiInputCaretOn() && (composing || from === to) ? caret : -1, this.wide(field, value.slice(0, from)), this.wide(field, value.slice(0, to)), composing);
    if (this.covered === 0) { setPan(0); return; }
    let bottom = pagePosition(this.root, n, N_Y) + mem.readI32(n, N_H) + 16 * PX - this.tree.places[0]!.y;
    for (let p = this.above(field); p !== undefined; p = this.above(p)) bottom -= p.y;
    setPan(Math.max(0, Math.min(this.covered * PX, bottom - (this.height - this.covered) * PX)));
  }
}

let ruler = 0, names = 0;
function transitionHandler(p: UIProps, code: number): UIProps["onTransitionRun"] {
  return code === E_RUN ? p.onTransitionRun : code === E_START ? p.onTransitionStart : code === E_END ? p.onTransitionEnd : p.onTransitionCancel;
}
function animationHandler(p: UIProps, code: number): UIProps["onAnimationStart"] {
  return code === E_ANIMATION ? p.onAnimationStart : code === E_ITERATION ? p.onAnimationIteration : p.onAnimationEnd;
}
function isText(place: Place): boolean { return place.kind === P_ELEMENT && place.element !== undefined && place.element.tagName === "input" && controlKind(place.element) === 0; }
// A button sends the form it is in unless it says that it is of another type.
function sends(e: UIElement): boolean { if (e.tagName !== "button") return false; const type = attributeText(e, "type"); return type !== "button" && type !== "reset"; }
function isSecret(place: Place): boolean { return place.element !== undefined && attributeText(place.element, "type") === "password"; }
// By its own `disabled` or by that of a <fieldset> around it.
function isOff(place: Place): boolean { return ((place.inside.node.stateBits ?? 0) & SELECTOR_STATE_DISABLED) !== 0; }
function canEdit(place: Place): boolean { return place.element !== undefined && !attributeOn(place.element, "readOnly") && !isOff(place); }
function takesFocus(place: Place): boolean { return place.kind === P_ELEMENT && place.element !== undefined && !isOff(place) && (place.element.tagName === "input" || isLink(place.element) || isHead(place.inside.node) || asksFocus(place)); }
// Says `tabIndex`.
function asksFocus(place: Place): boolean { return ((place.inside.node.stateBits ?? 0) & SELECTOR_STATE_TAKES_FOCUS) !== 0; }
// What the space presses. A click on it is its own, and gives the focus to nothing around it.
function isControl(place: Place): boolean { const tag = place.element?.tagName; return tag === "button" || tag === "input" || (tag === "summary" && isHead(place.inside.node)); }
function tabIndexOf(e: UIElement): number { const index = parseInt(attributeText(e, "tabIndex"), 10); return index === index ? index : 0; }
// Every handler of the app runs in here. The signals it sets are told to who listens to them after it, all at once. What it throws goes
// to the log, and the page goes on with what was done until then, like in a browser.
let logError = (text: string): void => console.error(text);
export function setErrorLog(log: (text: string) => void): void { logError = log; }
// Where a link goes. The pages are of the app and the rest is of the system, so the program says it (`ts-native-ui-app`).
let followLink = (address: string): void => { throw new Error("nothing here opens " + address); };
export function setLinks(follow: (address: string) => void): void { followLink = follow; }
function callApp(run: () => unknown): void {
  try { runReactiveTransaction(run); } catch (error) { logError("uncaught " + errorText(error)); }
}
function errorText(error: unknown): string { return error instanceof Error ? error.name + ": " + error.message : String(error); }
// A promise of the app failed and nothing handled it: the same log, and the page goes on too. `place` is where the app wrote it, "" when it did not.
export function logRejection(error: unknown, place: string): void {
  logError("uncaught (in promise) " + errorText(error) + (place === "" ? "" : ", at " + place));
}
function tell(e: UIElement, handler: UIEventHandler | undefined, type: UIPointerEvent["type"], value: string | undefined): void {
  if (handler !== undefined) callApp(() => handler({ type, value, x: 0, y: 0, target: e, currentTarget: e }));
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
