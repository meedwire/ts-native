// The modal <dialog>: which one answers, who had the focus before it, and how it is asked to close. While one is open the page behind it gets no
// touch, mouse, wheel nor key. It is the app that closes it: `onClose` only asks.
import { attributeOn, attributeText, isElement } from "@meedwire/ts-native-ui";
import type { Screen } from "./screen";
import type { Place, Top } from "./tree";

export class Modals {
  screen: Screen;
  // The one that answers.
  top: Place | undefined = undefined;
  // The last point that was asked about, and the last press, were beside it.
  beside = false;
  pressedBeside = false;
  constructor(screen: Screen) { this.screen = screen; }

  // The page was written again: `to` keeps the turn of `from`, and did not open again.
  follow(from: Place, to: Place): void {
    const { tops } = this.screen.tree;
    let was: Top | undefined = undefined, kept = 0;
    for (const top of tops) {
      if (top.had === from) top.had = to;
      if (top.place === from) was = top;
      else if (top.place === to && was !== undefined) { was.place = to; continue; }
      tops[kept] = top;
      kept += 1;
    }
    tops.length = kept;
    if (this.top === from) this.top = to;
  }
  // After the page changed. Returns whether the app was told of one that opened or closed.
  meet(): boolean {
    const { screen } = this, { tops } = screen.tree;
    if (tops.length === 0) return false;
    const was = this.top;
    // What the ones that closed under the next one give it back.
    let back: Place | undefined = undefined, last: Place | undefined = undefined, opened: Place | undefined = undefined, kept = 0, told = false;
    for (const top of tops) {
      const { place } = top, live = !place.gone && place.element !== undefined && screen.isShown(place);
      if (live !== top.open) {
        top.open = live;
        told = true;
        this.toggled(place, live);
        if (live) { top.had = screen.focus ?? back; opened = place; } else back ??= top.had;
      } else if (live && back !== undefined) top.had = back;
      if (live) { last = place; back = undefined; if (top.had !== undefined) screen.hold(top.had); }
      if (place.gone) continue;
      tops[kept] = top;
      kept += 1;
    }
    tops.length = kept;
    this.top = last;
    if (last !== was) screen.goInside(back);
    // One that was in the page before it opened has its `autoFocus` now, as a new one does.
    if (opened !== undefined && opened === last && screen.focus === undefined) {
      screen.tree.eager ??= screen.tree.places.find((one) => one.element !== undefined && attributeOn(one.element, "autoFocus") && this.admits(one));
    }
    return told;
  }
  // Whether a place can be reached.
  admits(place: Place): boolean { return this.top === undefined || this.screen.isIn(this.top, place.node); }
  // What the system does to leave: the modal takes it, even one that nobody can close. Returns whether there is one.
  leave(beside: boolean): boolean {
    const e = this.top?.element;
    if (e === undefined) return false;
    const by = attributeText(e, "closedBy"), { onClose } = e.props;
    if (onClose !== undefined && (beside ? by === "any" : by !== "none")) this.screen.tellApp(() => onClose({ type: "close", target: e, currentTarget: e }));
    return true;
  }
  private toggled(place: Place, open: boolean): void {
    const e = place.source;
    if (!isElement(e)) return;
    const { onToggle } = e.props;
    if (onToggle !== undefined) this.screen.tellApp(() => onToggle({ type: "toggle", open, target: e, currentTarget: e }));
  }
}
