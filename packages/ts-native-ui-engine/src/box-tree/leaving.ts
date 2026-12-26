// Elements the app no longer has, that stay on the screen while the animation of their `leaveClassName` runs: which ones, and where they go.
import { mem } from "native:mem";
import { attributeText, isElement, type UIElement, type UINode } from "@meedwire/ts-native-ui";
import { isMadeName } from "./cascade";
import { classText, nodeKinds } from "./compose";
import { kindList } from "./styles";
import { B_ELEMENT, F_ABSOLUTE, F_FIXED, N_BITS, N_SPAN, N_UP, NODE, S_FLAGS, nodeTable, styleOf } from "./tables";

// An element on its way out, while what is around it is replaced. PARENT: the node it goes on in, the last thing in it. KEPT: its nodes and
// their kinds, in the scratch. LEAVES: the class it gets, "" = it has it already.
export interface Leaver<P> { parent: number; count: number; kept: number; places: P[]; start: number; leaves: string }

// Whether a node is a box that its element makes: it is not one of the elements in it.
export function isMade(n: number): boolean { return isMadeName(kindList[mem.readI32(nodeKinds, (n - nodeTable) / NODE * 4)]?.node.tagName ?? ""); }
export function leaveClassOf(source: UINode): string { return isElement(source) ? attributeText(source, "leaveClassName") : ""; }
// Only what is out of the flow stays: anything else would hold the place of what comes after it.
export function mayStay(n: number): boolean { return (mem.readI32(styleOf(n), S_FLAGS) & (F_ABSOLUTE | F_FIXED)) !== 0; }
export function sameElement(a: UIElement, b: UINode): boolean { return isElement(b) && a.tagName === b.tagName && a.id === b.id && a.key === b.key && classText(a) === classText(b); }

// The node that took the place of `n`, among those from `fresh` to `end` that replace what starts at `first` in `parent`; 0 = none.
export function twinOf(n: number, parent: number, first: number, fresh: number, end: number): number {
  if (n === parent) return n;
  const up = n - mem.readI32(n, N_UP) * NODE, around = twinOf(up, parent, first, fresh, end);
  if (around === 0) return 0;
  const kind = mem.readI32(nodeKinds, (n - nodeTable) / NODE * 4), inside = up === parent;
  let alike = 0, turn = 0;
  for (let c = inside ? first : up + NODE; c < n; c += mem.readI32(c, N_SPAN) * NODE) {
    if ((mem.readI32(c, N_BITS) & B_ELEMENT) === 0 || isMade(c)) continue;
    turn += 1;
    if (mem.readI32(nodeKinds, (c - nodeTable) / NODE * 4) === kind) alike += 1;
  }
  let other = 0;
  const stop = inside ? end : around + mem.readI32(around, N_SPAN) * NODE;
  for (let c = inside ? fresh : around + NODE; c < stop; c += mem.readI32(c, N_SPAN) * NODE) {
    if ((mem.readI32(c, N_BITS) & B_ELEMENT) === 0 || isMade(c)) continue;
    const now = mem.readI32(nodeKinds, (c - nodeTable) / NODE * 4);
    if (now === kind) { if (alike === 0) return c; alike -= 1; }
    // Its class changed: the one at the same place, if it is of the same tag.
    if (turn === 0 && kindList[now]?.node.tagName === kindList[kind]?.node.tagName) other = c;
    turn -= 1;
  }
  return other;
}
