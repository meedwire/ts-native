// Where the pages of the history were scrolled to. What scrolls a page may be around it (the window, a box of a layout) and stay when
// another page comes: one that opens starts at its beginning, and one that comes back is where the person left it.
import { mem } from "native:mem";
import { isComponentNode, type UIComponentNode } from "@meedwire/ts-native-ui";
import { F_PAN_X, F_PAN_Y, N_SPAN, S_FLAGS, styleOf } from "./tables";
import { P_COMPONENT, P_ELEMENT, P_LIST, P_PAGE, addressOf, type Place, type Tree } from "./tree";

// Where a page shows: in the app, or in a modal or a tab, each with a history of its own. `at` is the place in it of the page that shows, and
// `opened` whether it was opened or came back. `moves` counts the changes of page.
export class PagePlace {
  at = 0;
  address = "";
  opened = true;
  scrolls: PageScrolls | undefined = undefined;
  // -1: nothing showed in it yet, and what it shows first has nothing to leave.
  constructor(public moves: number) {}
  tell(at: number, path: string): void {
    if (this.moves < 0) {
      this.scrolls = new PageScrolls(this, 0, at);
      this.moves = 0;
      this.at = at;
      this.address = path;
      return;
    }
    if (at === this.at && path === this.address) return;
    this.opened = at >= this.at;
    this.moves += 1;
    this.at = at;
    this.address = path;
    if (this !== mainPlace) apartMoves += 1;
  }
}
export const mainPlace = new PagePlace(0);
// The changes of page in all but the one of the app.
let apartMoves = 0;
export function movesApart(): number { return apartMoves; }
// The place of what holds a page, or a layout around it.
let placeOf: ((node: UIComponentNode) => PagePlace | undefined) | undefined = undefined;
export function tellPlaces(own: (node: UIComponentNode) => PagePlace | undefined): void { placeOf = own; }
const placeIn = (place: Place): PagePlace | undefined => place.kind === P_COMPONENT && isComponentNode(place.source) ? placeOf?.(place.source) : undefined;
/** Those that the tree shows, besides the one of the app. */
export function scrollsApart(tree: Tree): PageScrolls[] {
  const all: PageScrolls[] = [];
  for (const place of tree.places) {
    const own = placeIn(place);
    if (own === undefined || own === mainPlace) continue;
    const { scrolls } = own;
    if (scrolls !== undefined && all.indexOf(scrolls) < 0) all.push(scrolls);
  }
  return all;
}

// Something scrolled: its name, and which one it is of those with that name.
interface Kept { name: string; turn: number; x: number; y: number }

export class PageScrolls {
  // By place in the history.
  kept: Kept[][] = [];
  // Where the page that came back still has to go: what it had there may come later.
  wanted: Kept[] = [];
  constructor(readonly page: PagePlace, private moves = -1, private at = 0) {}

  // Before the page changes. Returns what goes to its beginning, or nothing when the page is the same.
  leave(tree: Tree): Place[] | undefined {
    const { moves, at: showing, opened } = this.page;
    if (moves === this.moves) return undefined;
    const scrolled: Place[] = [], kept: Kept[] = [], after: Kept[] = [];
    if (this.moves >= 0) {
      const all = scrollersOf(tree, this.page);
      for (const place of all) {
        if (place.x === 0 && place.y === 0) continue;
        const name = nameOf(place);
        const turn = all.filter((other) => nameOf(other) === name).indexOf(place);
        kept.push({ name, turn, x: place.x, y: place.y });
        // One that may go with the page goes as it is. If it stays it moves after that.
        if (goesAway(place)) after.push({ name, turn, x: 0, y: 0 }); else scrolled.push(place);
      }
    }
    while (this.kept.length <= Math.max(this.at, showing)) this.kept.push([]);
    this.kept[this.at] = kept;
    this.wanted = opened ? [] : this.kept[showing]!;
    if (after.length > 0) this.wanted = [...this.wanted, ...after.filter((one) => !this.wanted.some((other) => other.name === one.name && other.turn === one.turn))];
    this.kept.length = showing + 1;
    this.moves = moves;
    this.at = showing;
    return scrolled;
  }
  // After it. Returns whether something moved.
  arrive(tree: Tree): boolean {
    if (this.wanted.length === 0) return false;
    const all = scrollersOf(tree, this.page), left: Kept[] = [];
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

function goesAway(place: Place): boolean {
  for (let outer: Place | undefined = place; outer !== undefined; outer = outer.outer) if (outer.element?.props.leaveClassName !== undefined) return true;
  return false;
}
function nameOf(place: Place): string {
  const e = place.element;
  return place.kind === P_PAGE || e === undefined ? "" : e.id.length > 0 ? "#" + e.id : e.tagName + "." + e.className;
}
// What scrolls and holds the page or is in it, but not in the rows of a list, which come and go, nor in a page that has another place. All
// there is, without pages. Of one that is not of the app, only what is between it and the page that has it.
function scrollersOf(tree: Tree, page: PagePlace): Place[] {
  let holder: Place | undefined = undefined, first: Place | undefined = undefined;
  for (const place of tree.places) if (placeIn(place) === page) { first ??= place; holder = place; }
  if (holder === undefined || first === undefined) return [];
  const from = holder.node, to = from + holder.count, whole = page === mainPlace;
  let limit: Place | undefined = undefined;
  if (!whole) for (limit = first.outer; limit !== undefined && placeIn(limit) === undefined;) limit = limit.outer;
  return tree.places.filter((place) => {
    if (place.kind === P_PAGE) return whole;
    if (place.kind !== P_ELEMENT) return false;
    const n = addressOf(place.node);
    if ((mem.readI32(styleOf(n), S_FLAGS) & (F_PAN_X | F_PAN_Y)) === 0 || limit !== undefined && place.node < limit.node) return false;
    let around: PagePlace | undefined = undefined;
    for (let outer = place.outer; outer !== undefined; outer = outer.outer) { if (outer.kind === P_LIST) return false; around ??= placeIn(outer); }
    if (whole && around !== undefined && around !== page) return false;
    return place.node < to && place.node + mem.readI32(n, N_SPAN) > from;
  });
}
