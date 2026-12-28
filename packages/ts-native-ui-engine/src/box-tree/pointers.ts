// Pointer events of W3C: what each finger and the mouse tell the elements under them, and what `touch-action` keeps from scrolling. A page
// with no `onPointer*` keeps nothing here.
import { mem } from "native:mem";
import type { UIElement, UIPointerInputEvent, UIPointerInputHandler, UIProps } from "@meedwire/ts-native-ui";
import type { Screen } from "./screen";
import { F_ATOMIC, F_INLINE, F_PAN_X, F_PAN_Y, N_UP, NODE, RARE_TOUCH, S_FLAGS, S_RARE, rareOf, styleOf } from "./tables";
import { addressOf, type Place } from "./tree";

// A finger that moves no more than this, in px, is a touch: beyond it, it scrolls or it drags.
export const SLOP = 8;
export const BLOCKS_X = 1, BLOCKS_Y = 2;
type Kind = UIPointerInputEvent["type"];
// The one of the mouse, as in Chrome: the fingers go on from the next.
const MOUSE = 1;

// The axes that a finger may not scroll from a node: what `touch-action` says of it and of those around, up to the nearest box that scrolls.
export function touchBlocked(root: number, node: number): number {
  let blocked = 0;
  for (let n = node > 0 ? addressOf(node) : 0; n !== 0;) {
    const s = styleOf(n), flags = mem.readI32(s, S_FLAGS);
    // It does not apply to a box of a line, as in CSS.
    if ((flags & (F_INLINE | F_ATOMIC)) !== F_INLINE && mem.readI32(s, S_RARE) !== 0) blocked |= mem.readI32(rareOf(s), RARE_TOUCH);
    const up = mem.readI32(n, N_UP);
    if ((flags & (F_PAN_X | F_PAN_Y)) !== 0 || n === root || up === 0) break;
    n -= up * NODE;
  }
  return blocked;
}

// A finger, or the button of the mouse, while it is down.
interface Contact {
  host: number;
  mouse: boolean;
  id: number;
  primary: boolean;
  // Captured: everything goes to `capture`, wherever it is. A finger is, by where it went down, even when nobody there listens.
  captured: boolean;
  capture: Place | undefined;
  // The app asked for it: the click of the mouse goes there too.
  asked: boolean;
  x: number;
  y: number;
  downX: number;
  downY: number;
  // Of `touch-action` where it went down, and whether it already went far enough to be a pan or a drag.
  blocked: number;
  decided: boolean;
  // Scrolling took it: the app hears no more of it.
  canceled: boolean;
  // It moved and the app does not know yet.
  moved: boolean;
}

// One for all the elements of a path: `currentTarget` changes on the way up.
class Delivered implements UIPointerInputEvent {
  type: Kind;
  clientX: number;
  clientY: number;
  pointerId: number;
  pointerType: "mouse" | "touch";
  button: number;
  buttons: number;
  isPrimary: boolean;
  target: UIElement;
  currentTarget: UIElement;
  defaultPrevented = false;
  cancelBubble = false;
  private at: Place;
  private pointers: Pointers;
  constructor(pointers: Pointers, kind: Kind, contact: Contact | undefined, x: number, y: number, at: Place, target: UIElement) {
    this.pointers = pointers;
    this.type = kind;
    this.clientX = x;
    this.clientY = y;
    this.pointerId = contact === undefined ? MOUSE : contact.id;
    this.pointerType = contact === undefined || contact.mouse ? "mouse" : "touch";
    this.button = kind === "pointermove" ? -1 : 0;
    this.buttons = kind === "pointerdown" || (kind === "pointermove" && contact !== undefined) ? 1 : 0;
    this.isPrimary = contact === undefined || contact.primary;
    this.at = at;
    this.target = target;
    this.currentTarget = target;
  }
  stand(at: Place, element: UIElement): void { this.at = at; this.currentTarget = element; }
  preventDefault(): void { if (this.type !== "pointercancel") this.defaultPrevented = true; }
  stopPropagation(): void { this.cancelBubble = true; }
  setPointerCapture(pointerId: number): void { this.pointers.capture(pointerId, this.at); }
  releasePointerCapture(pointerId: number): void { this.pointers.release(pointerId, this.at); }
}

export class Pointers {
  screen: Screen;
  call: (run: () => unknown) => void;
  contacts: Contact[] = [];
  nextId = MOUSE + 1;
  // Some move waits for the frame.
  waiting = false;
  // Of the mouse with no button down.
  hoverX = -1;
  hoverY = -1;
  hovered = false;
  // Who the app gave the mouse to, at the last button that was let go.
  clickAt: Place | undefined = undefined;

  constructor(screen: Screen, call: (run: () => unknown) => void) {
    this.screen = screen;
    this.call = call;
  }
  private find(host: number): Contact | undefined {
    for (const contact of this.contacts) if (contact.host === host) return contact;
    return undefined;
  }
  private drop(contact: Contact): void { const at = this.contacts.indexOf(contact); if (at >= 0) this.contacts.splice(at, 1); }
  // What a host says, before the screen does anything with it. Returns whether the app prevented what a `pointerdown` does by itself.
  down(host: number, x: number, y: number, mouse: boolean): boolean {
    this.flush();
    const stale = this.find(host);
    if (stale !== undefined) this.drop(stale);
    const node = this.screen.at(x, y), place = this.screen.holderOf(node);
    let primary = true;
    for (const other of this.contacts) if (!other.mouse) primary = false;
    const contact: Contact = {
      host, mouse, id: mouse ? MOUSE : this.nextId++, primary: mouse || primary, captured: !mouse, capture: mouse || place === undefined ? undefined : this.screen.hold(place), asked: false,
      x, y, downX: x, downY: y, blocked: mouse ? 0 : touchBlocked(this.screen.root, node), decided: false, canceled: false, moved: false,
    };
    this.contacts.push(contact);
    return this.send("pointerdown", contact, place, x, y);
  }
  move(host: number, x: number, y: number, mouse: boolean): void {
    const contact = this.find(host);
    if (contact === undefined) {
      if (!mouse || (x === this.hoverX && y === this.hoverY)) return;
      this.hoverX = x;
      this.hoverY = y;
      this.hovered = this.waiting = true;
      this.screen.wake = 0;
      return;
    }
    if (contact.canceled || (x === contact.x && y === contact.y)) return;
    if (!contact.mouse && !contact.decided) {
      const across = Math.abs(x - contact.downX), along = Math.abs(y - contact.downY);
      if (Math.max(across, along) > SLOP) {
        contact.decided = true;
        // As Chrome: a pan that `touch-action` allows takes the fingers, whether something can scroll that way or not.
        if ((contact.blocked & (across > along ? BLOCKS_X : BLOCKS_Y)) === 0) { this.cancelTouches(); return; }
      }
    }
    contact.x = x;
    contact.y = y;
    contact.moved = this.waiting = true;
    this.screen.wake = 0;
  }
  up(host: number, x: number, y: number): void {
    this.flush();
    this.clickAt = undefined;
    const contact = this.find(host);
    if (contact === undefined) return;
    // The mouse that was let go here has not moved yet.
    if (contact.mouse) { this.hoverX = x; this.hoverY = y; }
    if (!contact.canceled) {
      this.send("pointerup", contact, this.under(contact, x, y), x, y);
      if (contact.mouse && contact.asked) this.clickAt = contact.capture;
    }
    this.drop(contact);
  }
  // The system took the pointer. All the fingers of a gesture go together.
  cancel(host: number): void {
    const contact = this.find(host);
    if (contact === undefined) return;
    if (!contact.mouse) {
      this.cancelTouches();
      for (let i = this.contacts.length - 1; i >= 0; i--) if (!this.contacts[i]!.mouse) this.contacts.splice(i, 1);
      return;
    }
    this.flush();
    this.send("pointercancel", contact, this.under(contact, contact.x, contact.y), 0, 0);
    this.drop(contact);
  }
  private cancelTouches(): void {
    this.flush();
    for (const contact of this.contacts.slice()) {
      if (contact.mouse || contact.canceled) continue;
      contact.canceled = true;
      // With no point, as Chrome.
      this.send("pointercancel", contact, this.under(contact, contact.x, contact.y), 0, 0);
    }
  }
  // The moves since the last frame, each pointer with its last position.
  flush(): void {
    if (!this.waiting) return;
    this.waiting = false;
    if (this.hovered) {
      this.hovered = false;
      this.send("pointermove", undefined, this.screen.holderOf(this.screen.at(this.hoverX, this.hoverY)), this.hoverX, this.hoverY);
    }
    for (const contact of this.contacts.slice()) {
      if (!contact.moved || contact.canceled) continue;
      contact.moved = false;
      this.send("pointermove", contact, this.under(contact, contact.x, contact.y), contact.x, contact.y);
    }
  }
  private under(contact: Contact, x: number, y: number): Place | undefined {
    const capture = contact.capture;
    if (contact.captured && (capture === undefined || !capture.gone)) return capture;
    return this.screen.holderOf(this.screen.at(x, y));
  }
  // From an element up, like any event of the web, and whether one of them prevented it.
  private send(kind: Kind, contact: Contact | undefined, from: Place | undefined, x: number, y: number): boolean {
    const target = from?.element;
    if (target === undefined) return false;
    let event: Delivered | undefined = undefined;
    for (let place = from; place !== undefined; place = this.screen.above(place)) {
      const e = place.element;
      if (e === undefined) continue;
      const handler = handlerOf(e.props, kind);
      if (handler === undefined) continue;
      const delivered: Delivered = event ?? new Delivered(this, kind, contact, x, y, place, target);
      event = delivered;
      delivered.stand(place, e);
      this.call(() => handler(delivered));
      if (delivered.cancelBubble) break;
    }
    if (event === undefined) return false;
    this.screen.settle();
    return event.defaultPrevented;
  }
  // Every `pointerId` the app has is of a pointer that is down, or of the mouse.
  capture(pointerId: number, place: Place): void {
    for (const contact of this.contacts) {
      if (contact.id !== pointerId) continue;
      contact.capture = this.screen.hold(place);
      contact.captured = contact.asked = true;
      return;
    }
    if (pointerId !== MOUSE) throw new Error("NotFoundError: no pointer " + pointerId + " is down");
  }
  release(pointerId: number, place: Place): void {
    for (const contact of this.contacts) {
      if (contact.id !== pointerId || contact.capture !== place) continue;
      contact.capture = undefined;
      contact.captured = contact.asked = false;
    }
  }
  // An element that was written again is elsewhere.
  follow(from: Place, to: Place): void { for (const contact of this.contacts) if (contact.capture === from) contact.capture = to; }
}

function handlerOf(p: UIProps, kind: Kind): UIPointerInputHandler | undefined {
  return kind === "pointerdown" ? p.onPointerDown : kind === "pointermove" ? p.onPointerMove : kind === "pointerup" ? p.onPointerUp : p.onPointerCancel;
}
