// CSS transitions: when an element gets another style, the values that change go from what it shows to the new ones. They are read from the
// two records and written in a record of its own, so an instant costs a copy and a few numbers, and no style is computed.
import "native:string";
import { Map } from "native:map";
import { mem } from "native:mem";
import { ntuiWebMotionEaseText, ntuiWebMotionParseTime, ntuiWebMotionSplitList } from "../motion-timing";
import { ntuiWebMotionInterpolate, ntuiWebMotionLonghandsOf } from "../motion-values";
import { addFilters, filterBits } from "./filters";
import { addShadows, addTransform, followWay, keepLooksIn, transformWay, type TransformWay } from "./looks";
import {
  AUTO, F_HOLDS_ABSOLUTE, F_HOLDS_FIXED, F_PERCENT_EDGES, F_PLAIN_ITEM, F_PLAIN_LINE, F_RATIO_BORDER, L_BACKED, L_BEHIND, L_BORDER, L_FILL, L_FILTERED, L_GROUP, L_HIDDEN, L_LAYER, L_MOVED, L_OVAL, L_ROUND, L_SHADOW,
  L_SIDES, S_ASCENT, S_BASIS, S_BT, S_COLUMN_GAP, S_DESCENT, S_DOWN, S_FILL, S_FILTER, S_FLAGS, S_GROW, S_H, S_INK, S_IT, S_LINE, S_LINES, S_MARK, S_MAX_H, S_MAX_W, S_MIN_H, S_MIN_W, S_MT, S_OPACITY, S_PAINT,
  S_RADII, S_ROW_GAP, S_SHADOW, S_SHRINK, S_SIZE, S_SPACING, S_TOP, S_TRANSFORM, S_UP, S_W, S_X_HALF, S_Z, STYLE, addExpression, lengthWord, resolveFixed, setExpression, styleTable, wordPercent,
} from "./tables";

// One item of `transition`, in ms. The last one that names a property counts.
export interface Turn { property: string; time: number; delay: number; easing: string }

// What a value is in a record. EDGE: a padding, that is kept with the border. SIZE: a width or a height, that is kept with both. METRIC: a
// number of the text and those that go with it.
const V_COLOR = 0, V_LENGTH = 1, V_EDGE = 2, V_SIZE = 3, V_FLOAT = 4, V_WHOLE = 5, V_METRIC = 6, V_HIDDEN = 7, V_TRANSFORM = 8, V_SHADOW = 9, V_FILTER = 10;
interface Property { name: string; at: number; kind: number; low: number }
const properties: Property[] = [];
const NO_LOW = -1e9;
function property(name: string, at: number, kind: number, low: number): void { properties.push({ name, at, kind, low }); }
const sides = ["top", "right", "bottom", "left"], corners = ["top-left", "top-right", "bottom-right", "bottom-left"];
// The borders before the paddings and those before the sizes: each is kept with the ones before.
property("color", S_INK, V_COLOR, 0);
property("background-color", S_FILL, V_COLOR, 0);
for (let i = 0; i < 4; i++) property("border-" + sides[i]! + "-color", S_LINES + i * 4, V_COLOR, 0);
for (let i = 0; i < 4; i++) property("border-" + sides[i]! + "-width", S_BT + i * 4, V_LENGTH, 0);
for (let i = 0; i < 4; i++) property("padding-" + sides[i]!, S_IT + i * 4, V_EDGE, 0);
property("width", S_W, V_SIZE, 0);
property("height", S_H, V_SIZE, 0);
property("min-width", S_MIN_W, V_SIZE, 0);
property("max-width", S_MAX_W, V_SIZE, 0);
property("min-height", S_MIN_H, V_SIZE, 0);
property("max-height", S_MAX_H, V_SIZE, 0);
property("flex-basis", S_BASIS, V_SIZE, 0);
for (let i = 0; i < 4; i++) property("margin-" + sides[i]!, S_MT + i * 4, V_LENGTH, NO_LOW);
for (let i = 0; i < 4; i++) property(sides[i]!, S_TOP + i * 4, V_LENGTH, NO_LOW);
for (let i = 0; i < 4; i++) property("border-" + corners[i]! + "-radius", S_RADII + i * 4, V_LENGTH, 0);
property("row-gap", S_ROW_GAP, V_LENGTH, 0);
property("column-gap", S_COLUMN_GAP, V_LENGTH, 0);
property("flex-grow", S_GROW, V_FLOAT, 0);
property("flex-shrink", S_SHRINK, V_FLOAT, 0);
property("opacity", S_OPACITY, V_FLOAT, 0);
property("z-index", S_Z, V_WHOLE, NO_LOW);
property("letter-spacing", S_SPACING, V_WHOLE, NO_LOW);
property("font-size", S_SIZE, V_METRIC, 0);
property("line-height", S_LINE, V_METRIC, 0);
property("visibility", S_PAINT, V_HIDDEN, 0);
property("transform", S_TRANSFORM, V_TRANSFORM, 0);
property("box-shadow", S_SHADOW, V_SHADOW, 0);
property("filter", S_FILTER, V_FILTER, 0);
property("backdrop-filter", S_FILTER, V_FILTER, 0);
const sizeFields = [S_SIZE, S_LINE, S_UP, S_DOWN, S_ASCENT, S_DESCENT, S_X_HALF], lineFields = [S_LINE, S_UP, S_DOWN];

// What goes from an element to those inside it, unless they say it themselves: SAYS_ is what a style says.
export const SAYS_COLOR = 1, SAYS_SEEN = 2, SAYS_SIZE = 4, SAYS_SPACING = 8, SAYS_LINE = 16;
// And that the text directly in it is not shown, that of a closed <details>.
export const SAYS_SHUT = 32;
function goesInside(name: string): number {
  return name === "color" ? SAYS_COLOR : name === "visibility" ? SAYS_SEEN : name === "font-size" ? SAYS_SIZE : name === "letter-spacing" ? SAYS_SPACING : name === "line-height" ? SAYS_LINE : 0;
}

const knownTurns = new Map<string, Turn[]>();
// The items of the four properties. None, when nothing takes time.
export function turnsOf(names: string, times: string, easings: string, delays: string): Turn[] | undefined {
  const key = names + "|" + times + "|" + easings + "|" + delays, known = knownTurns.get(key);
  if (known !== undefined) return known.length > 0 ? known : undefined;
  const out: Turn[] = [], time = ntuiWebMotionSplitList(times), easing = ntuiWebMotionSplitList(easings), delay = ntuiWebMotionSplitList(delays), list = ntuiWebMotionSplitList(names);
  let any = false;
  for (let i = 0; i < list.length; i++) {
    const turn: Turn = { property: "", time: ntuiWebMotionParseTime(time[i % time.length] ?? "0s"), delay: ntuiWebMotionParseTime(delay[i % delay.length] ?? "0s"), easing: easing[i % easing.length] ?? "ease" };
    if (turn.time + turn.delay > 0) any = true;
    for (const name of longhands(list[i]!)) out.push({ ...turn, property: name });
  }
  knownTurns.set(key, any ? out : []);
  return any ? out : undefined;
}
function longhands(name: string): string[] {
  if (name === "background") return ["background-color"];
  if (name === "translate" || name === "rotate" || name === "scale") return ["transform"];
  if (name === "border") return [...ntuiWebMotionLonghandsOf("border-width"), ...ntuiWebMotionLonghandsOf("border-color")];
  if (name === "flex") return ["flex-grow", "flex-shrink", "flex-basis"];
  if (name === "font") return ["font-size", "line-height"];
  if (name.startsWith("border-") && sides.includes(name.slice(7))) return [name + "-width", name + "-color"];
  const parts = ntuiWebMotionLonghandsOf(name);
  return parts.length > 0 ? parts : [name];
}
function turnOf(turns: Turn[], name: string): Turn | undefined {
  for (let i = turns.length - 1; i >= 0; i--) { const turn = turns[i]!; if (turn.property === name || turn.property === "all") return turn; }
  return undefined;
}

// A value: a number and a percentage, or a text. Not `plain` when nothing goes between it and another one.
interface Value { n: number; percent: number; text: string; plain: boolean }
function sameValue(a: Value, b: Value): boolean { return a.n === b.n && a.percent === b.percent && a.text === b.text && a.plain === b.plain; }

// A value on its way. BORN: when it was asked for, -1 = in the next frame. PART: how much of the whole way it is, when it goes back before the
// end of another one that left from BACK. WAY: of a transform, that is written from numbers at the part GONE of it; below WAITING it has not begun.
interface Change { property: Property; from: Value; to: Value; back: Value; part: number; time: number; delay: number; easing: string; born: number; begun: boolean; now: Value; word: number; way: TransformWay | undefined; gone: number }
// The records of its own that an element with changes shows, and those they stand for; the first one is that of the element. SAYS: which of what goes inside gets there.
export interface Changes { list: Change[]; bases: number[]; own: number[]; says: number[]; looks: number; turn: string; shadow: string; filter: string; backdrop: string; origin: string; fontSize: number; axis: number }
// What a style says that is not in its record.
export interface Words { turn: string; shadow: string; filter: string; backdrop: string; origin: string; fontSize: number; axis: number }

function wordAt(s: number, at: number): number { return mem.readI32(s, at); }
function plainWord(word: number): boolean { return (word & 1) === 0 ? word > lengthWord(AUTO + 4) : wordPercent(word) > -1e9; }
// The edges a size of a record is kept with, in units: along the page for the heights.
function edgesOf(s: number, at: number, axis: number): number {
  if ((wordAt(s, S_FLAGS) & F_RATIO_BORDER) !== 0) return 0;
  const tall = at === S_H || at === S_MIN_H || at === S_MAX_H || (at === S_BASIS && axis === 2), first = S_IT + (tall ? 0 : 4);
  const a = wordAt(s, first), b = wordAt(s, first + 8);
  return ((a | b) & 1) !== 0 ? 0 : (a >> 1) + (b >> 1);
}
function valueOf(s: number, p: Property, words: Words): Value {
  const at = p.at, kind = p.kind;
  if (kind === V_TRANSFORM) return { n: 0, percent: 0, text: words.turn === "" ? "none" : words.turn, plain: true };
  if (kind === V_SHADOW) return { n: 0, percent: 0, text: words.shadow === "" ? "none" : words.shadow, plain: true };
  if (kind === V_FILTER) return { n: 0, percent: 0, text: (p.name === "filter" ? words.filter : words.backdrop) || "none", plain: true };
  if (kind === V_FLOAT) return { n: mem.readF32(s, at), percent: 0, text: "", plain: true };
  if (kind === V_HIDDEN) return { n: (wordAt(s, at) & L_HIDDEN) !== 0 ? 0 : 1, percent: 0, text: "", plain: true };
  const word = wordAt(s, at);
  if (kind === V_COLOR || kind === V_WHOLE || kind === V_METRIC) return { n: word, percent: 0, text: "", plain: true };
  if (!plainWord(word)) return { n: word, percent: 0, text: "", plain: false };
  const less = kind === V_EDGE ? resolveFixed(wordAt(s, at - S_IT + S_BT)) : kind === V_SIZE ? edgesOf(s, at, words.axis) : 0;
  return { n: resolveFixed(word) - less, percent: wordPercent(word), text: "", plain: true };
}

function mixed(a: number, b: number, p: number): number { return a + (b - a) * p; }
// Between two colors, with what is transparent counting less.
function mixedColor(a: number, b: number, p: number): number {
  const from = (a >>> 24) / 255, to = (b >>> 24) / 255, alpha = Math.min(1, Math.max(0, mixed(from, to, p)));
  if (alpha === 0) return 0;
  let out = Math.round(alpha * 255) << 24;
  for (let i = 0; i < 24; i += 8) {
    const part = Math.round(mixed(((a >>> i) & 255) * from, ((b >>> i) & 255) * to, p) / alpha);
    out |= (part < 0 ? 0 : part > 255 ? 255 : part) << i;
  }
  return out;
}
// How far a change is at an instant, from 0 to 1 and beyond both where the curve goes.
const WAITING = -1e9;
function partOf(c: Change, now: number): number {
  const gone = c.born < 0 ? 0 : now - c.born - c.delay;
  if (gone < 0) return WAITING;
  return c.time <= 0 || gone >= c.time ? 1 : ntuiWebMotionEaseText(c.easing, gone / c.time);
}
function isOver(c: Change, now: number): boolean { return c.born >= 0 && now - c.born >= c.delay + c.time; }
function valueNow(c: Change, now: number): Value {
  const p = partOf(c, now), kind = c.property.kind, from = c.from, to = c.to;
  c.gone = p;
  if (p === WAITING) return from;
  if (isOver(c, now)) return to;
  if (kind === V_TRANSFORM && c.way !== undefined && c.way.known) return from;
  if (kind === V_TRANSFORM || kind === V_SHADOW || kind === V_FILTER) return { n: 0, percent: 0, text: ntuiWebMotionInterpolate(c.property.name, from.text, to.text, p, ""), plain: true };
  if (kind === V_COLOR) return { n: mixedColor(from.n, to.n, p), percent: 0, text: "", plain: true };
  if (kind === V_HIDDEN) return p <= 0 ? from : p >= 1 ? to : { n: 1, percent: 0, text: "", plain: true };
  const n = mixed(from.n, to.n, p), percent = mixed(from.percent, to.percent, p);
  return { n: percent === 0 && n < c.property.low ? c.property.low : n, percent, text: "", plain: true };
}

// The same, for another change to leave from.
function valueLeft(c: Change): Value {
  if (c.way === undefined || !c.way.known || c.gone === WAITING || c.now === c.to) return c.now;
  return { n: 0, percent: 0, text: ntuiWebMotionInterpolate(c.property.name, c.from.text, c.to.text, c.gone, ""), plain: true };
}

// Told of each event: the code of the handler, the property and the time in seconds.
export type Tell = (code: number, name: string, seconds: number) => void;
export const E_RUN = 0, E_START = 1, E_END = 2, E_CANCEL = 3, E_ANIMATION = 4, E_ITERATION = 5, E_ANIMATION_END = 6;

// The changes of an element that showed the record `shown` and has the record `base` now. OLD: those that were on their way.
export function changesFor(old: Changes | undefined, shown: number, was: Words, base: number, words: Words, turns: Turn[] | undefined, now: number, tell: Tell): Change[] {
  const out: Change[] = [];
  for (const p of properties) {
    let going: Change | undefined = undefined;
    if (old !== undefined) for (const c of old.list) if (c.property === p) going = c;
    const turn = turns === undefined ? undefined : turnOf(turns, p.name);
    if (going === undefined && turn === undefined) continue;
    const to = valueOf(base, p, words);
    if (going !== undefined) {
      if (turn !== undefined && sameValue(going.to, to)) { out.push(going); continue; }
      tell(E_CANCEL, p.name, going.born < 0 ? 0 : Math.max(0, now - going.born - going.delay) / 1000);
    }
    if (turn === undefined || turn.time + turn.delay <= 0) continue;
    const from = going === undefined ? valueOf(shown, p, was) : valueLeft(going);
    if (!from.plain || !to.plain || sameValue(from, to)) continue;
    let part = 1, back = from;
    if (going !== undefined && sameValue(going.back, to)) {
      const gone = Math.max(0, Math.min(1, partOf(going, now)));
      part = gone * going.part + 1 - going.part;
      back = going.to;
    }
    tell(E_RUN, p.name, turn.delay < 0 ? -turn.delay / 1000 : 0);
    out.push({ property: p, from, to, back, part, time: Math.max(0, turn.time) * part, delay: turn.delay < 0 ? turn.delay * part : turn.delay, easing: turn.easing, born: -1, begun: false, now: from, word: -1, way: undefined, gone: WAITING });
  }
  return out;
}

// What of the changes goes to those inside.
export function changesInside(list: Change[]): number {
  let out = 0;
  for (const c of list) out |= goesInside(c.property.name);
  return out;
}
// Whether something of the text changes size, that is laid out again.
export function changesText(changes: Changes): boolean { return changes.list.some((c) => (goesInside(c.property.name) & (SAYS_SIZE | SAYS_SPACING | SAYS_LINE)) !== 0); }

function writeWord(s: number, at: number, c: Change, units: number, percent: number): void {
  if (percent === 0) { mem.writeI32(s, at, lengthWord(units)); return; }
  if (c.word < 0) c.word = addExpression(units, percent); else setExpression(c.word, units, percent);
  mem.writeI32(s, at, c.word);
}
function writeText(s: number, base: number, c: Change, v: Value): void {
  const name = c.property.name, at = c.property.at;
  if (c.property.kind === V_HIDDEN) { mem.writeI32(s, S_PAINT, (wordAt(s, S_PAINT) & ~L_HIDDEN) | (v.n > 0 ? 0 : L_HIDDEN)); return; }
  if (c.property.kind === V_METRIC) {
    // The rest of the record goes with the size.
    const k = c.to.n === 0 ? 1 : v.n / c.to.n;
    for (const field of name === "font-size" ? sizeFields : lineFields) mem.writeI32(s, field, Math.round(wordAt(base, field) * k));
    if (name === "font-size") return;
    const up = Math.floor((v.n - wordAt(s, S_ASCENT) - wordAt(s, S_DESCENT)) / 2) + wordAt(s, S_ASCENT);
    mem.writeI32(s, S_UP, up);
    mem.writeI32(s, S_DOWN, wordAt(s, S_LINE) - up);
    return;
  }
  // The line under a text has its color, unless it was given one.
  if (name === "color" && wordAt(base, S_MARK) === wordAt(base, S_INK)) mem.writeI32(s, S_MARK, v.n);
  mem.writeI32(s, at, Math.round(v.n));
}
// Writes the records of an element at an instant. Returns whether something is still on its way after it.
export function writeChanges(changes: Changes, now: number, tell: Tell): boolean {
  let goes = false, over = false;
  for (const c of changes.list) {
    if (c.born < 0) c.born = now;
    if (c.property.kind === V_TRANSFORM && (c.way === undefined || c.way.origin !== changes.origin || c.way.fontSize !== changes.fontSize)) c.way = transformWay(c.from.text, c.to.text, changes.origin, changes.fontSize);
    c.now = valueNow(c, now);
    if (!c.begun && now - c.born >= c.delay) { c.begun = true; tell(E_START, c.property.name, c.delay < 0 ? -c.delay / 1000 : 0); }
    if (isOver(c, now)) { over = true; tell(E_END, c.property.name, c.time / 1000); } else goes = true;
  }
  showChanges(changes);
  if (over) changes.list = changes.list.filter((c) => !isOver(c, now));
  return goes;
}
// The same without the clock: what each change has now.
export function showChanges(changes: Changes): void {
  for (let i = 0; i < changes.own.length; i++) {
    const s = styleTable + changes.own[i]! * STYLE, base = styleTable + changes.bases[i]! * STYLE;
    mem.copy(s, base, STYLE);
    if (i === 0) { writeOwn(s, base, changes); continue; }
    for (const c of changes.list) if ((goesInside(c.property.name) & changes.says[i]!) !== 0) writeText(s, base, c, c.now);
  }
}
function writeOwn(s: number, base: number, changes: Changes): void {
  let boxes = false, looks = 0, grouped = false, filter = changes.filter, backdrop = changes.backdrop, filtered = false;
  for (const c of changes.list) {
    const p = c.property, v = c.now, at = p.at, kind = p.kind;
    if (kind === V_FILTER) { filtered = true; const text = v.text === "none" ? "" : v.text; if (p.name === "filter") filter = text; else backdrop = text; }
    else if (kind === V_COLOR && at !== S_INK) { mem.writeI32(s, at, v.n); looks |= at === S_FILL ? 1 : 2; }
    else if (kind === V_FLOAT) { mem.writeF32(s, at, at === S_OPACITY && v.n > 1 ? 1 : v.n); if (at === S_OPACITY) grouped = true; }
    else if (kind === V_LENGTH || kind === V_EDGE || kind === V_SIZE) {
      if (kind === V_LENGTH && at >= S_RADII) looks |= 4; else { boxes = true; if (at >= S_BT && at < S_TOP) looks |= 2; }
      const less = kind === V_EDGE ? resolveFixed(wordAt(s, at - S_IT + S_BT)) : kind === V_SIZE ? edgesOf(s, at, changes.axis) : 0, was = wordAt(s, at);
      writeWord(s, at, c, v.n + less, v.percent);
      if (kind !== V_SIZE && at >= S_IT && at < S_TOP) grow(s, base, at, was, changes.axis, kind === V_LENGTH);
    } else if (kind === V_TRANSFORM || kind === V_SHADOW) {
      keepLooksIn(changes.looks);
      if (kind === V_TRANSFORM) {
        const way = c.way, going = way !== undefined && way.known && c.gone !== WAITING && v !== c.to;
        const moved = going ? followWay(way, c.gone) : addTransform(v.text, changes.origin, changes.fontSize);
        mem.writeI32(s, S_TRANSFORM, moved);
        mem.writeI32(s, S_PAINT, (wordAt(s, S_PAINT) & ~L_MOVED) | (moved !== 0 ? L_MOVED : 0));
        mem.writeI32(s, S_FLAGS, wordAt(s, S_FLAGS) | F_HOLDS_ABSOLUTE | F_HOLDS_FIXED);
        grouped = true;
      } else {
        const shadows = addShadows(v.text, wordAt(s, S_INK), changes.fontSize);
        mem.writeI32(s, S_SHADOW, shadows);
        mem.writeI32(s, S_PAINT, (wordAt(s, S_PAINT) & ~L_SHADOW) | (shadows !== 0 ? L_SHADOW : 0));
      }
      keepLooksIn(0);
    } else writeText(s, base, c, v);
    if (at === S_Z && kind === V_WHOLE) mem.writeI32(s, S_PAINT, (wordAt(s, S_PAINT) & ~L_BEHIND) | (v.n < 0 ? L_BEHIND : 0));
  }
  if (filtered) {
    keepLooksIn(changes.looks);
    mem.writeI32(s, S_FILTER, addFilters(filter, backdrop));
    keepLooksIn(0);
    mem.writeI32(s, S_PAINT, (wordAt(s, S_PAINT) & ~(L_FILTERED | L_BACKED)) | filterBits(s));
    mem.writeI32(s, S_FLAGS, wordAt(s, S_FLAGS) | F_HOLDS_ABSOLUTE | F_HOLDS_FIXED);
    grouped = true;
  }
  if (grouped) mem.writeI32(s, S_PAINT, wordAt(s, S_PAINT) | L_LAYER | L_GROUP);
  if (looks !== 0) lookAgain(s);
  if (boxes) plainAgain(s);
}
// An edge of a record went from `was` to what it is now: what is kept with it goes too.
function grow(s: number, base: number, at: number, was: number, axis: number, border: boolean): void {
  const now = wordAt(s, at);
  if (((was | now) & 1) !== 0) return;
  const more = now - was;
  if (border) { const padding = at - S_BT + S_IT; if ((wordAt(s, padding) & 1) === 0) mem.writeI32(s, padding, wordAt(s, padding) + more); }
  if ((wordAt(base, S_FLAGS) & F_RATIO_BORDER) !== 0) return;
  const side = ((border ? at - S_BT : at - S_IT) >> 2) & 1;
  for (const size of side === 1 ? [S_W, S_MIN_W, S_MAX_W, S_BASIS] : [S_H, S_MIN_H, S_MAX_H, S_BASIS]) {
    if (size === S_BASIS && (axis === 2) === (side === 1)) continue;
    const word = wordAt(s, size);
    if ((word & 1) === 0 && plainWord(word)) mem.writeI32(s, size, word + more);
  }
}
// The bits of what is painted, from the values.
function lookAgain(s: number): void {
  let bits = wordAt(s, S_PAINT) & ~(L_FILL | L_BORDER | L_SIDES | L_ROUND | L_OVAL), fixed = false, first = 0, lines = 0;
  if (wordAt(s, S_FILL) >>> 24 !== 0) bits |= L_FILL;
  for (let i = 0; i < 4; i++) {
    const radius = wordAt(s, S_RADII + i * 4), line = wordAt(s, S_LINES + i * 4);
    if (radius !== 0) { bits |= L_ROUND | L_OVAL; if ((radius & 1) === 0) fixed = true; }
    if (wordAt(s, S_BT + i * 4) === 0) continue;
    if (line >>> 24 !== 0) bits |= L_BORDER;
    if (lines > 0 && line !== first) bits |= L_SIDES;
    first = line;
    lines += 1;
  }
  if (fixed) bits &= ~L_OVAL;
  if ((bits & L_BORDER) === 0) bits &= ~L_SIDES;
  if ((bits & L_SIDES) === 0 && lines > 0) mem.writeI32(s, S_LINES, first);
  mem.writeI32(s, S_PAINT, bits);
}
// Percentages take a box out of the short ways of the layout.
function plainAgain(s: number): void {
  let flags = wordAt(s, S_FLAGS), odd = 0;
  for (let i = 0; i < 4; i++) { odd |= wordAt(s, S_MT + i * 4); if ((wordAt(s, S_IT + i * 4) & 1) !== 0) flags = (flags | F_PERCENT_EDGES) & ~(F_PLAIN_ITEM | F_PLAIN_LINE); }
  for (const at of [S_H, S_MIN_H, S_MAX_H, S_MIN_W, S_MAX_W]) odd |= wordAt(s, at);
  if ((odd & 1) !== 0) flags &= ~F_PLAIN_ITEM;
  if (((wordAt(s, S_ROW_GAP) | wordAt(s, S_COLUMN_GAP)) & 1) !== 0) flags &= ~F_PLAIN_LINE;
  mem.writeI32(s, S_FLAGS, flags);
}
