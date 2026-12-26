// Where the pages of the history were scrolled to. What scrolls a page may be around it (the window, a box of a layout) and stay when
// another page comes: one that opens starts at its beginning, and one that comes back is where the person left it.
import { mem } from "native:mem";
import { isComponentNode, type UINode } from "@meedwire/ts-native-ui";
import { F_PAN_X, F_PAN_Y, N_SPAN, S_FLAGS, styleOf } from "./tables";
import { P_COMPONENT, P_ELEMENT, P_LIST, P_PAGE, addressOf, type Place, type Tree } from "./tree";

// The page that shows: its place in the history, and whether it was opened or came back. `moves` counts the changes of page.
let moves = 0, showing = 0, address = "", opened = true;
// What holds the page, and the layouts around it.
let slot: ((props: { depth: number }) => UINode) | undefined = undefined;
export function tellSlot(holder: (props: { depth: number }) => UINode): void { slot = holder; }
export function tellPage(at: number, path: string): void {
  if (at === showing && path === address) return;
  opened = at >= showing;
  moves += 1;
  showing = at;
  address = path;
}

// Something scrolled: its name, and which one it is of those with that name.
interface Kept { name: string; turn: number; x: number; y: number }

export class PageScrolls {
  moves = -1;
  at = 0;
  // By place in the history.
  kept: Kept[][] = [];
  // Where the page that came back still has to go: what it had there may come later.
  wanted: Kept[] = [];

  // Before the page changes. Returns what goes to its beginning, or nothing when the page is the same.
  leave(tree: Tree): Place[] | undefined {
    if (moves === this.moves) return undefined;
    const scrolled: Place[] = [], kept: Kept[] = [];
    if (this.moves >= 0) {
      const all = scrollersOf(tree);
      for (const place of all) {
        if (place.x === 0 && place.y === 0) continue;
        const name = nameOf(place);
        kept.push({ name, turn: all.filter((other) => nameOf(other) === name).indexOf(place), x: place.x, y: place.y });
        scrolled.push(place);
      }
    }
    while (this.kept.length <= Math.max(this.at, showing)) this.kept.push([]);
    this.kept[this.at] = kept;
    this.wanted = opened ? [] : this.kept[showing]!;
    this.kept.length = showing + 1;
    this.moves = moves;
    this.at = showing;
    return scrolled;
  }
  // After it. Returns whether something moved.
  arrive(tree: Tree): boolean {
    if (this.wanted.length === 0) return false;
    const all = scrollersOf(tree), left: Kept[] = [];
    let moved = false;
    for (const one of this.wanted) {
      const place = all.filter((other) => nameOf(other) === one.name)[one.turn];
      if (place === undefined) { left.push(one); continue; }
      const { x, y } = place;
      const short = tree.scrollTo(place, one.x, one.y);
      if (place.x === x && place.y === y) { if (short) left.push(one); continue; }
      moved = true;
      tree.settle();
      if (short) left.push(one);
    }
    this.wanted = left;
    return moved;
  }
}

function nameOf(place: Place): string {
  const e = place.element;
  return place.kind === P_PAGE || e === undefined ? "" : e.id.length > 0 ? "#" + e.id : e.tagName + "." + e.className;
}
// What scrolls and holds the page or is in it, but not in the rows of a list, which come and go. All there is, without pages.
function scrollersOf(tree: Tree): Place[] {
  let holder: Place | undefined = undefined;
  for (const place of tree.places) if (place.kind === P_COMPONENT && isComponentNode(place.source) && place.source.component === slot) holder = place;
  if (holder === undefined) return [];
  const from = holder.node, to = from + holder.count;
  return tree.places.filter((place) => {
    if (place.kind === P_PAGE) return true;
    const n = addressOf(place.node);
    if (place.kind !== P_ELEMENT || (mem.readI32(styleOf(n), S_FLAGS) & (F_PAN_X | F_PAN_Y)) === 0) return false;
    for (let outer = place.outer; outer !== undefined; outer = outer.outer) if (outer.kind === P_LIST) return false;
    return place.node < to && place.node + mem.readI32(n, N_SPAN) > from;
  });
}
