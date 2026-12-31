// The <legend> of a <fieldset>: on its top border, with the content under it. Only an app that has one takes it (`useLegends`, `program.ts`).
import { mem } from "native:mem";
import { LEGEND_STYLES } from "@meedwire/ts-native-ui-css";
import { addDefaults } from "./cascade";
import { alignShift, contribution, edgeOf, fixedMargins, place, setFrames, settleFloat, shiftChildren, type Frames } from "./layout";
import { paintBox, roundOf, spaceOf } from "./paint";
import {
  AUTO, B_ESCAPES, B_LENDS, B_THROUGH, F_ABSOLUTE, F_FIXED, F_NONE, L_BORDER, L_BOX, L_DASHED, L_SHADOW, L_SIDES, N_BASE, N_BITS, N_CONTAINER, N_H, N_LAST, N_MAX, N_MIN, N_SPAN, N_STYLE, N_W, N_X, NODE,
  S_BT, S_FLAGS, S_IL, S_IR, S_MB, S_ML, S_MR, STYLE, newStyle, resolve, resolveFixed, styleOf, styleResets, styleTable,
} from "./tables";

// The <legend> that is on the top border of a <fieldset>, or 0. It is the first child and B_LENDS, as `compose.ts` marks it.
function legendOf(n: number): number {
  const c = n + NODE;
  if (mem.readI32(n, N_SPAN) === 1 || (mem.readI32(c, N_BITS) & B_LENDS) === 0) return 0;
  return (mem.readI32(styleOf(c), S_FLAGS) & (F_NONE | F_ABSOLUTE | F_FIXED)) === 0 ? c : 0;
}
// While what is in the <fieldset> is arranged, its <legend> is `display: none`, so that nothing of the layout has to know of it. The styles of those
// hidden now, of one <fieldset> inside another.
const shownStyles: number[] = [];
let hidden = 0, hiddenAt = -1;
function hide(legend: number): void {
  if (hiddenAt !== styleResets()) {
    hiddenAt = styleResets();
    hidden = newStyle();
    mem.writeI32(styleTable + hidden * STYLE, S_FLAGS, F_NONE);
  }
  shownStyles.push(mem.readI32(legend, N_STYLE));
  mem.writeI32(legend, N_STYLE, hidden);
}
function show(legend: number): void { mem.writeI32(legend, N_STYLE, shownStyles.pop()!); }
// A <legend> is as wide as what it says. Returns how much of it goes past the top border, which is what the content goes down by.
function sizeLegend(n: number, s: number, legend: number, w: number): number {
  const container = mem.readI32(n, N_CONTAINER), cs = styleOf(legend);
  const width = Math.max(0, w - resolve(mem.readI32(s, S_IL), container) - resolve(mem.readI32(s, S_IR), container));
  settleFloat(legend, cs, width, AUTO, edgeOf(resolve(mem.readI32(cs, S_ML), width)) + edgeOf(resolve(mem.readI32(cs, S_MR), width)));
  const over = mem.readI32(legend, N_H) + edgeOf(resolve(mem.readI32(cs, S_MB), width)) - resolveFixed(mem.readI32(s, S_BT));
  return over > 0 ? over : 0;
}
// Where it goes: at the start of the content, or where `text-align` or `auto` margins say. One lower than the border is in its middle.
function placeLegend(n: number, s: number, legend: number, w: number, h: number, extra: number): void {
  const container = mem.readI32(n, N_CONTAINER), cs = styleOf(legend), left = resolve(mem.readI32(s, S_IL), container);
  const width = Math.max(0, w - left - resolve(mem.readI32(s, S_IR), container));
  const ml = resolve(mem.readI32(cs, S_ML), width), mr = resolve(mem.readI32(cs, S_MR), width);
  const free = width - mem.readI32(legend, N_W) - edgeOf(ml) - edgeOf(mr);
  const shift = ml === AUTO ? (free <= 0 ? 0 : mr === AUTO ? free >> 1 : free) : mr === AUTO ? 0 : alignShift(s, free, true);
  place(legend, cs, left + edgeOf(ml) + shift, extra > 0 ? 0 : (resolveFixed(mem.readI32(s, S_BT)) - mem.readI32(legend, N_H)) >> 1, width, h);
}

class Legends implements Frames {
  hide(n: number): boolean {
    const legend = legendOf(n);
    if (legend !== 0) hide(legend);
    return legend !== 0;
  }
  // The box is at least as wide as the legend.
  widen(n: number, insets: number): void {
    const legend = n + NODE;
    show(legend);
    const cs = styleOf(legend), edges = fixedMargins(cs);
    mem.writeI32(n, N_MIN, Math.max(mem.readI32(n, N_MIN), contribution(legend, cs, true) + edges + insets));
    mem.writeI32(n, N_MAX, Math.max(mem.readI32(n, N_MAX), contribution(legend, cs, false) + edges + insets));
  }
  open(n: number, s: number, w: number): number {
    const legend = legendOf(n);
    if (legend === 0) return -1;
    const extra = sizeLegend(n, s, legend, w);
    hide(legend);
    return extra;
  }
  // The content goes under the legend; no margin of it leaves the box through what the legend is in.
  shut(n: number, s: number, w: number, h: number, tall: number, extra: number): number {
    const legend = n + NODE;
    show(legend);
    shiftChildren(n, n + mem.readI32(n, N_SPAN) * NODE, extra);
    if (mem.readI32(n, N_BASE) !== AUTO) {
      mem.writeI32(n, N_BASE, mem.readI32(n, N_BASE) + extra);
      mem.writeI32(n, N_LAST, mem.readI32(n, N_LAST) + extra);
    }
    mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) & ~(B_THROUGH | B_ESCAPES));
    placeLegend(n, s, legend, w, h, extra);
    return tall + extra;
  }
  // The box starts where the middle of the legend is, and its top border is open behind it. It is painted in the four parts around and under
  // the gap, so that no pixel of a translucent one is painted twice.
  paint(n: number, s: number, look: number, x: number, y: number, w: number, h: number, space: number): boolean {
    const legend = legendOf(n);
    if (legend === 0) return false;
    const round = (look & L_SHADOW) !== 0 ? roundOf(space) : space;
    const bt = resolveFixed(mem.readI32(s, S_BT)), tall = mem.readI32(legend, N_H);
    const down = tall > bt ? (tall - bt) >> 1 : 0, from = x + mem.readI32(legend, N_X), to = from + mem.readI32(legend, N_W), far = 1 << 28, top = y + down, high = h - down;
    if (bt === 0 || (look & L_BORDER) === 0) { paintBox(s, look, x, top, w, high, round); return true; }
    paintBox(s, look, x, top, w, high, spaceOf(-far, -far, from, far, false, round));
    paintBox(s, look, x, top, w, high, spaceOf(to, -far, far, far, false, round));
    paintBox(s, look, x, top, w, high, spaceOf(from, top + bt, to, far, false, round));
    const under = look & ~(L_BORDER | L_SIDES | L_DASHED);
    if ((under & L_BOX) !== 0) paintBox(s, under, x, top, w, high, spaceOf(from, top, to, top + bt, false, round));
    return true;
  }
}

/** Puts the <legend> on the border of its <fieldset>, for an app that has one. */
export function useLegends(): void {
  setFrames(new Legends());
  addDefaults(LEGEND_STYLES);
}
