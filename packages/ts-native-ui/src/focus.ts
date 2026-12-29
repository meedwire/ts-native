// The app gives the focus to an element, as `focus()` of a page's element. The screen takes the wish after it did what the signals ask,
// so an element that is only now being put on the page can be named too.
import { markContentChanged } from "./signals.ts";

let wanted = "";

/** Gives the focus to the element with this id ("#search"). One that is not on the page, or takes no focus, changes nothing. */
export function focusOn(id: string): void { wanted = id; markContentChanged(); }
export function takeFocusWanted(): string { const id = wanted; if (id !== "") wanted = ""; return id; }
