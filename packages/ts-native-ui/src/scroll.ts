// The app scrolls a box, as `scrollTo()` of a page's element. The screen takes the wish after it did what the signals ask, so a box that is only
// now being put on the page can be named too.
import { markContentChanged } from "./signals.ts";

export interface UIScrollTarget {
  /** In px from the beginning, as `scrollX` of the event. What is left out stays. */
  left?: number;
  top?: number;
  /** "smooth" goes there in a quarter of a second; without it the box is there at once. */
  behavior?: "auto" | "smooth";
}
export interface UIScrollWish { id: string; left: number | undefined; top: number | undefined; smooth: boolean }

let wishes: UIScrollWish[] = [];

/**
 * Scrolls the box with this id ("#board"), no further than its contents go, and to where it comes to rest when it snaps. It has to be one that
 * a person can scroll. One that is not on the page changes nothing. The box hears it in its `onScroll`.
 */
export function scrollTo(id: string, target: UIScrollTarget): void {
  wishes.push({ id, left: target.left, top: target.top, smooth: target.behavior === "smooth" });
  markContentChanged();
}
export function takeScrollWishes(): UIScrollWish[] { const all = wishes; if (all.length > 0) wishes = []; return all; }
