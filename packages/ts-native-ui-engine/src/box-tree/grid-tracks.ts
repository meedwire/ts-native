// The arithmetic of a grid: which cells each item takes and how wide each track is (CSS Grid 1, 8.5 and 11). It works on records in
// the scratch memory and asks nothing of the boxes: what an item needs of its tracks was measured before.
import { mem } from "native:mem";
import {
  AUTO, FIT_CONTENT, GRID_AT, GRID_AUTO, GRID_COUNT, GRID_FIRST, GRID_FIT, GRID_REPEAT, GRID_TRACK, GT_FR, GT_LIMIT, GT_MAX, GT_MIN, MAX_CONTENT, MIN_CONTENT,
  PLACE_BACK, PLACE_LINE, PLACE_PAST, PLACE_SHIFT, PLACE_SPAN, gridTable, resolve, whole,
} from "./tables";

// ITEM. COLUMN and ROW: the first track, or AUTO; the span follows each. SOLID: later items look whether they fall on it. LEAST, SMALL and
// MOST: the minimum, min-content and max-content contributions to the axis being sized, with margins. FLOOR: the minimum one when the
// automatic minimum does not apply; BARE says that it may not.
export const GRID_ITEM = 96;
export const GI_NODE = 0, GI_ORDER = 4, GI_ALIGN = 8, GI_JUSTIFY = 12, GI_COLUMN = 16, GI_COLUMNS = 20, GI_ROW = 24, GI_ROWS = 28, GI_ML = 32, GI_MR = 36, GI_MT = 40, GI_MB = 44;
export const GI_WIDTH = 48, GI_HEIGHT = 52, GI_ASCENT = 56, GI_SHIM = 60, GI_LEAST = 64, GI_SMALL = 68, GI_MOST = 72, GI_FLOOR = 76, GI_BARE = 80, GI_SOLID = 84;

// TRACK. GROWTH: the growth limit. PLAN and GOT: what a step adds, and what one item adds. AT: where it starts.
export const TRACK = 44;
const TR_MIN = 0, TR_MAX = 4, TR_FR = 8, TR_LIMIT = 12, TR_GROWTH = 20, TR_PLAN = 24, TR_GOT = 28, TR_BITS = 32;
export const TR_BASE = 16, TR_AT = 36, TR_ASCENT = 40;
const T_MIN_AUTO = 1, T_MIN_SMALL = 2, T_MIN_MOST = 4, T_MAX_SMALL = 8, T_MAX_MOST = 16, T_FLEX = 32, T_EMPTY = 64, T_GROWS = 128, T_TOUCHED = 256, T_FIXED = 512, T_STRETCH = 1024;
const T_MIN_ANY = T_MIN_AUTO | T_MIN_SMALL | T_MIN_MOST, T_MAX_ANY = T_MAX_SMALL | T_MAX_MOST;
const NO_LIMIT = 1073741823;

// The first track and how many an item takes, from the codes of its two lines. EXPLICIT: how many tracks the grid says it has.
export function placeAcross(item: number, at: number, start: number, end: number, explicit: number): void {
  const from = lineOf(start, explicit), to = lineOf(end, explicit);
  let first = AUTO, span = 1;
  if (from !== AUTO && to !== AUTO) { first = from < to ? from : to; span = from === to ? 1 : from < to ? to - from : from - to; }
  else if (from !== AUTO) { first = from; span = spanOf(end); }
  else if (to !== AUTO) { span = spanOf(start); first = to - span; }
  else span = start === 0 ? spanOf(end) : spanOf(start);
  mem.writeI32(item, at, first);
  mem.writeI32(item, at + 4, span);
}
function lineOf(code: number, explicit: number): number {
  const kind = code >> PLACE_SHIFT, value = code & ((1 << PLACE_SHIFT) - 1);
  return kind === PLACE_LINE ? value - 1 : kind === PLACE_BACK ? explicit + 1 - value : kind === PLACE_PAST ? explicit + value : AUTO;
}
function spanOf(code: number): number { return code >> PLACE_SHIFT === PLACE_SPAN ? code & ((1 << PLACE_SHIFT) - 1) : 1; }

// How many times the repeated tracks fit in ROOM.
export function repeatTimes(axis: number, room: number, gap: number): number {
  if (mem.readI32(axis, GRID_AT) === 0) return 0;
  if (room < 0) return 1;
  const count = mem.readI32(axis, GRID_COUNT), repeated = mem.readI32(axis, GRID_REPEAT), first = gridTable + mem.readI32(axis, GRID_FIRST);
  let others = 0, one = 0;
  for (let i = 0; i < count + repeated; i++) {
    const track = first + i * GRID_TRACK, min = resolve(mem.readI32(track, GT_MIN), room), max = resolve(mem.readI32(track, GT_MAX), room);
    const size = max < 0 ? min : min > max ? min : max;
    if (i < count) others += size + gap; else one += (size > 0 ? size : 0) + gap;
  }
  const times = one > 0 ? ((room + gap - others) / one) | 0 : 1;
  return times < 1 ? 1 : times > 4096 ? 4096 : times;
}
export function templateCount(axis: number, times: number): number { return mem.readI32(axis, GRID_COUNT) + times * mem.readI32(axis, GRID_REPEAT); }

// Tracks before and after the ones the grid says it has, after `placeItems`.
export let columnsBefore = 0, columnCount = 0, rowsBefore = 0, rowCount = 0;
let solids = 0;
function covered(items: number, count: number, item: number, minor: number, major: number, across: number, along: number): boolean {
  if (solids === 0) return false;
  const right = across + mem.readI32(item, minor + 4), bottom = along + mem.readI32(item, major + 4);
  for (let i = 0; i < count; i++) {
    const other = items + i * GRID_ITEM;
    if (mem.readI32(other, GI_SOLID) === 0) continue;
    const x = mem.readI32(other, minor), y = mem.readI32(other, major);
    if (x < right && x + mem.readI32(other, minor + 4) > across && y < bottom && y + mem.readI32(other, major + 4) > along) return true;
  }
  return false;
}
function makeSolid(item: number): void { mem.writeI32(item, GI_SOLID, 1); solids += 1; }

// MINOR is the axis a line of the flow goes along: the columns when it flows by rows.
export function placeItems(items: number, count: number, down: boolean, dense: boolean, columns: number, rows: number): void {
  const minor = down ? GI_ROW : GI_COLUMN, major = down ? GI_COLUMN : GI_ROW;
  let low = 0, high = down ? rows : columns, first = 0, last = down ? columns : rows, widest = 0, waiting = 0;
  solids = 0;
  for (let i = 0; i < count; i++) {
    const item = items + i * GRID_ITEM, x = mem.readI32(item, minor), y = mem.readI32(item, major), wide = mem.readI32(item, minor + 4);
    if (x !== AUTO) { if (x < low) low = x; if (x + wide > high) high = x + wide; }
    if (y !== AUTO) { if (y < first) first = y; if (y + mem.readI32(item, major + 4) > last) last = y + mem.readI32(item, major + 4); }
    if (x !== AUTO && y !== AUTO) { makeSolid(item); continue; }
    if (x === AUTO && y === AUTO && wide > widest) widest = wide;
    waiting += 1;
  }
  if (waiting > 0) {
    for (let i = 0; i < count; i++) {
      const item = items + i * GRID_ITEM, y = mem.readI32(item, major);
      if (y === AUTO || mem.readI32(item, minor) !== AUTO) continue;
      let x = low;
      // Past the ones that this step put in the same line.
      if (!dense) for (let k = 0; k < i; k++) {
        const other = items + k * GRID_ITEM;
        if (mem.readI32(other, GI_SOLID) === 2 && mem.readI32(other, major) === y) x = Math.max(x, mem.readI32(other, minor) + mem.readI32(other, minor + 4));
      }
      while (covered(items, count, item, minor, major, x, y)) x += 1;
      mem.writeI32(item, minor, x);
      makeSolid(item);
      mem.writeI32(item, GI_SOLID, 2);
      if (x + mem.readI32(item, minor + 4) > high) high = x + mem.readI32(item, minor + 4);
    }
    if (low + widest > high) high = low + widest;
    let x = low, y = first, was = 0, wasLong = 0;
    for (let i = 0; i < count; i++) {
      const item = items + i * GRID_ITEM, wide = mem.readI32(item, minor + 4), long = mem.readI32(item, major + 4), own = mem.readI32(item, minor);
      if (mem.readI32(item, major) !== AUTO) continue;
      if (own !== AUTO) {
        if (dense) y = first; else if (own < x) y += 1;
        while (covered(items, count, item, minor, major, own, y)) y += 1;
        x = own;
        was = 0;
      } else {
        // One like the one before cannot go before it.
        if (dense && (wide !== was || long !== wasLong)) { x = low; y = first; }
        while (true) {
          if (x + wide > high) { x = low; y += 1; continue; }
          if (!covered(items, count, item, minor, major, x, y)) break;
          x += 1;
        }
        was = wide;
        wasLong = long;
      }
      mem.writeI32(item, minor, x);
      mem.writeI32(item, major, y);
      if (dense || long > 1) makeSolid(item);
      if (y + long > last) last = y + long;
      x += wide;
    }
  }
  for (let i = 0; i < count; i++) {
    const item = items + i * GRID_ITEM;
    mem.writeI32(item, minor, mem.readI32(item, minor) - low);
    mem.writeI32(item, major, mem.readI32(item, major) - first);
  }
  columnsBefore = down ? -first : -low;
  rowsBefore = down ? -low : -first;
  columnCount = down ? last - first : high - low;
  rowCount = down ? high - low : last - first;
}

// Writes the tracks of an axis: what the template says, and the automatic ones around it. FIELD: GI_COLUMN or GI_ROW.
export function openTracks(tracks: number, count: number, axis: number, before: number, times: number, room: number, items: number, itemCount: number, field: number): void {
  const template = templateCount(axis, times), at = mem.readI32(axis, GRID_AT) - 1, repeated = mem.readI32(axis, GRID_REPEAT), autos = mem.readI32(axis, GRID_AUTO), own = mem.readI32(axis, GRID_COUNT);
  const first = gridTable + mem.readI32(axis, GRID_FIRST), base = room < 0 ? AUTO : room;
  for (let i = 0; i < count; i++) {
    const track = tracks + i * TRACK, place = i - before;
    let from = -1;
    if (place >= 0 && place < template) from = at < 0 || place < at ? place : place < at + times * repeated ? own + (place - at) % repeated : place - times * repeated;
    else if (autos > 0) from = own + repeated + (place < 0 ? autos - 1 - (-place - 1) % autos : (place - template) % autos);
    let min = AUTO, max = AUTO, limit = NO_LIMIT, fr = -1;
    if (from >= 0) {
      const said = first + from * GRID_TRACK;
      min = resolve(mem.readI32(said, GT_MIN), base);
      max = resolve(mem.readI32(said, GT_MAX), base);
      fr = mem.readF32(said, GT_FR);
      const most = resolve(mem.readI32(said, GT_LIMIT), base);
      if (most >= 0) limit = most;
    }
    if (min > FIT_CONTENT && min < 0) min = 0;
    if (max > FIT_CONTENT && max < 0) max = 0;
    let bits = min === AUTO ? T_MIN_AUTO : min === MIN_CONTENT ? T_MIN_SMALL : min === MAX_CONTENT ? T_MIN_MOST : 0;
    if (fr >= 0) bits |= T_FLEX;
    else bits |= max === AUTO ? T_MAX_MOST | T_STRETCH : max === MIN_CONTENT ? T_MAX_SMALL : max === MAX_CONTENT ? T_MAX_MOST : 0;
    const floor = min > 0 ? min : 0, growth = fr >= 0 || max <= FIT_CONTENT ? NO_LIMIT : max > floor ? max : floor;
    mem.writeI32(track, TR_MIN, min); mem.writeI32(track, TR_MAX, max); mem.writeF32(track, TR_FR, fr); mem.writeI32(track, TR_LIMIT, limit);
    mem.writeI32(track, TR_BASE, floor); mem.writeI32(track, TR_GROWTH, growth);
    mem.writeI32(track, TR_PLAN, 0); mem.writeI32(track, TR_GOT, 0); mem.writeI32(track, TR_BITS, bits);
    mem.writeI32(track, TR_AT, 0); mem.writeI32(track, TR_ASCENT, 0);
  }
  if (mem.readI32(axis, GRID_FIT) === 0 || times === 0) return;
  for (let i = before + at; i < before + at + times * repeated; i++) {
    let used = false;
    for (let k = 0; k < itemCount && !used; k++) { const item = items + k * GRID_ITEM, from = mem.readI32(item, field); used = from <= i && from + mem.readI32(item, field + 4) > i; }
    if (used) continue;
    const track = tracks + i * TRACK;
    mem.writeI32(track, TR_BITS, T_EMPTY); mem.writeI32(track, TR_BASE, 0); mem.writeI32(track, TR_GROWTH, 0); mem.writeF32(track, TR_FR, -1);
    mem.writeI32(track, TR_MAX, 0); mem.writeI32(track, TR_MIN, 0);
  }
}

// How many tracks of a range were not dropped for being empty: the gaps are between those.
export function liveTracks(tracks: number, from: number, end: number): number {
  let live = 0;
  for (let i = from; i < end; i++) if ((mem.readI32(tracks, i * TRACK + TR_BITS) & T_EMPTY) === 0) live += 1;
  return live;
}
function gapsIn(tracks: number, from: number, end: number, gap: number): number {
  if (gap === 0) return 0;
  const live = liveTracks(tracks, from, end);
  return live > 1 ? (live - 1) * gap : 0;
}
function bitsIn(tracks: number, from: number, end: number): number {
  let bits = 0;
  for (let i = from; i < end; i++) bits |= mem.readI32(tracks, i * TRACK + TR_BITS);
  return bits;
}
export function tracksSize(tracks: number, count: number, gap: number): number {
  let sum = gapsIn(tracks, 0, count, gap);
  for (let i = 0; i < count; i++) sum += mem.readI32(tracks, i * TRACK + TR_BASE);
  return sum;
}
// The minimum contribution: with the automatic minimum only where a track asks for it, and no more than fixed tracks give.
function leastOf(item: number, tracks: number, from: number, end: number, gap: number): number {
  const least = mem.readI32(item, GI_LEAST), floor = mem.readI32(item, GI_FLOOR);
  if (mem.readI32(item, GI_BARE) === 0) return least;
  const bits = bitsIn(tracks, from, end);
  if ((bits & T_MIN_AUTO) === 0 || (end - from > 1 && (bits & T_FLEX) !== 0)) return floor;
  let room = gapsIn(tracks, from, end, gap);
  for (let i = from; i < end; i++) {
    const track = tracks + i * TRACK, limit = Math.min(mem.readI32(track, TR_LIMIT), mem.readI32(track, TR_MAX) > FIT_CONTENT && (mem.readI32(track, TR_BITS) & T_FLEX) === 0 ? mem.readI32(track, TR_MAX) : NO_LIMIT);
    if (limit === NO_LIMIT) return least;
    room += limit;
  }
  return least < room ? least : room > floor ? room : floor;
}

// Divides what an item still needs between the tracks of MASK it goes over, up to their limits and then past them.
function shareNeed(tracks: number, from: number, end: number, need: number, mask: number, beyond: number, limits: boolean): void {
  let room = need, open = 0;
  for (let i = from; i < end; i++) {
    const track = tracks + i * TRACK, base = mem.readI32(track, TR_BASE), growth = mem.readI32(track, TR_GROWTH);
    room -= limits && growth !== NO_LIMIT ? growth : base;
    mem.writeI32(track, TR_GOT, 0);
    if ((mem.readI32(track, TR_BITS) & mask) !== 0) { open += 1; mem.writeI32(track, TR_BITS, mem.readI32(track, TR_BITS) | T_TOUCHED); }
  }
  if (room <= 0 || open === 0) return;
  let some = 0;
  for (let i = from; i < end; i++) { const bits = mem.readI32(tracks, i * TRACK + TR_BITS); if ((bits & mask) !== 0 && (bits & beyond) !== 0) some += 1; }
  for (let pass = 0; pass < 2 && room > 0; pass++) {
    while (room > 0) {
      open = 0;
      for (let i = from; i < end; i++) if (roomOf(tracks + i * TRACK, mask, beyond, limits, pass, some) > 0) open += 1;
      if (open === 0) break;
      // As in `maximize`.
      const share = (room / open) | 0;
      let filled = false;
      for (let i = from; i < end; i++) {
        const track = tracks + i * TRACK, left = roomOf(track, mask, beyond, limits, pass, some);
        if (left <= 0 || left >= share) continue;
        mem.writeI32(track, TR_GOT, mem.readI32(track, TR_GOT) + left);
        room -= left;
        filled = true;
      }
      for (let i = from; i < end && !filled; i++) {
        const track = tracks + i * TRACK, left = roomOf(track, mask, beyond, limits, pass, some);
        if (left <= 0) continue;
        const part = (room / open) | 0, add = left < part ? left : part;
        mem.writeI32(track, TR_GOT, mem.readI32(track, TR_GOT) + add);
        room -= add;
        open -= 1;
      }
    }
  }
  for (let i = from; i < end; i++) {
    const track = tracks + i * TRACK, got = mem.readI32(track, TR_GOT);
    if (got > mem.readI32(track, TR_PLAN)) mem.writeI32(track, TR_PLAN, got);
  }
}
function roomOf(track: number, mask: number, beyond: number, limits: boolean, pass: number, some: number): number {
  const bits = mem.readI32(track, TR_BITS);
  if ((bits & mask) === 0 || (pass === 1 && some > 0 && (bits & beyond) === 0)) return 0;
  const growth = mem.readI32(track, TR_GROWTH), base = mem.readI32(track, TR_BASE), size = (limits && growth !== NO_LIMIT ? growth : base) + mem.readI32(track, TR_GOT), fit = mem.readI32(track, TR_LIMIT);
  if (pass === 1) return fit === NO_LIMIT || size < fit ? (fit === NO_LIMIT ? NO_LIMIT : fit - size) : some > 0 ? 0 : NO_LIMIT;
  let cap = limits ? (growth === NO_LIMIT || (bits & T_GROWS) !== 0 ? NO_LIMIT : growth) : growth;
  if (fit < cap) cap = fit;
  return cap === NO_LIMIT ? NO_LIMIT : cap - size;
}
// Between flexible tracks, by their factors.
function shareFlexible(tracks: number, from: number, end: number, need: number, mask: number): void {
  let room = need, sum = 0, open = 0;
  for (let i = from; i < end; i++) {
    const track = tracks + i * TRACK, bits = mem.readI32(track, TR_BITS);
    room -= mem.readI32(track, TR_BASE);
    if ((bits & T_FLEX) === 0 || (bits & mask) === 0) continue;
    sum += mem.readF32(track, TR_FR);
    open += 1;
  }
  if (room <= 0 || open === 0) return;
  for (let i = from; i < end; i++) {
    const track = tracks + i * TRACK, bits = mem.readI32(track, TR_BITS);
    if ((bits & T_FLEX) === 0 || (bits & mask) === 0) continue;
    const fr = mem.readF32(track, TR_FR), got = (sum > 0 ? room * fr / sum : room / open) | 0;
    room -= got;
    sum -= fr;
    open -= 1;
    if (got > mem.readI32(track, TR_PLAN)) mem.writeI32(track, TR_PLAN, got);
  }
}
function takePlans(tracks: number, count: number, limits: boolean, grows: boolean): void {
  for (let i = 0; i < count; i++) {
    const track = tracks + i * TRACK, bits = mem.readI32(track, TR_BITS), plan = mem.readI32(track, TR_PLAN), base = mem.readI32(track, TR_BASE) + (limits ? 0 : plan), growth = mem.readI32(track, TR_GROWTH);
    let next = bits & ~T_TOUCHED;
    if (limits) {
      next &= ~T_GROWS;
      if ((bits & T_TOUCHED) !== 0) {
        if (growth !== NO_LIMIT) mem.writeI32(track, TR_GROWTH, growth + plan);
        else { mem.writeI32(track, TR_GROWTH, base + plan); if (grows) next |= T_GROWS; }
      }
    } else {
      mem.writeI32(track, TR_BASE, base);
      if (growth < base) mem.writeI32(track, TR_GROWTH, base);
    }
    mem.writeI32(track, TR_PLAN, 0);
    mem.writeI32(track, TR_BITS, next);
  }
}

const STEP_LEAST = 0, STEP_SMALL = 1, STEP_MOST = 2, STEP_LIMIT_SMALL = 3, STEP_LIMIT_MOST = 4;
function growFor(tracks: number, count: number, items: number, itemCount: number, field: number, gap: number, span: number, flexible: boolean, intrinsic: boolean): void {
  for (let step = STEP_LEAST; step <= (flexible ? STEP_MOST : STEP_LIMIT_MOST); step++) {
    const mask = step === STEP_LEAST ? T_MIN_ANY : step === STEP_SMALL ? T_MIN_SMALL | T_MIN_MOST | (intrinsic ? T_MIN_AUTO : 0) : step === STEP_MOST ? T_MIN_MOST : step === STEP_LIMIT_SMALL ? T_MAX_ANY : T_MAX_MOST;
    for (let k = 0; k < itemCount; k++) {
      const item = items + k * GRID_ITEM, from = mem.readI32(item, field), wide = mem.readI32(item, field + 4), end = from + wide;
      if (wide < 2 || (!flexible && wide !== span)) continue;
      const bits = bitsIn(tracks, from, end);
      if (((bits & T_FLEX) !== 0) !== flexible || (bits & mask) === 0) continue;
      const need = (step === STEP_LEAST ? leastOf(item, tracks, from, end, gap) : mem.readI32(item, step === STEP_SMALL || step === STEP_LIMIT_SMALL ? GI_SMALL : GI_MOST)) - gapsIn(tracks, from, end, gap);
      if (flexible) shareFlexible(tracks, from, end, need, mask);
      else shareNeed(tracks, from, end, need, mask, step === STEP_MOST ? T_MAX_MOST : T_MAX_ANY, step >= STEP_LIMIT_SMALL);
    }
    takePlans(tracks, count, step >= STEP_LIMIT_SMALL, step === STEP_LIMIT_SMALL);
  }
}

// The size of one `fr` that fills SPACE.
function sizeOfFr(tracks: number, from: number, end: number, space: number): number {
  for (let i = from; i < end; i++) { const track = tracks + i * TRACK; mem.writeI32(track, TR_BITS, mem.readI32(track, TR_BITS) & ~T_FIXED); }
  while (true) {
    let left = space, sum = 0;
    for (let i = from; i < end; i++) {
      const track = tracks + i * TRACK;
      if ((mem.readI32(track, TR_BITS) & (T_FLEX | T_FIXED)) === T_FLEX) sum += mem.readF32(track, TR_FR); else left -= mem.readI32(track, TR_BASE);
    }
    const one = left > 0 ? left / (sum > 1 ? sum : 1) : 0;
    let again = false;
    for (let i = from; i < end; i++) {
      const track = tracks + i * TRACK, bits = mem.readI32(track, TR_BITS);
      if ((bits & (T_FLEX | T_FIXED)) !== T_FLEX || mem.readI32(track, TR_BASE) <= one * mem.readF32(track, TR_FR)) continue;
      mem.writeI32(track, TR_BITS, bits | T_FIXED);
      again = true;
    }
    if (!again) return one;
  }
}

// ROOM: the size there is, AUTO for as much as the contents ask, or MIN_CONTENT for as little. STRETCH: the automatic tracks take what is left.
export function sizeTracks(tracks: number, count: number, items: number, itemCount: number, field: number, room: number, gap: number, stretch: boolean): void {
  const all = bitsIn(tracks, 0, count), intrinsic = room < 0;
  if ((all & (T_MIN_ANY | T_MAX_ANY)) !== 0) {
    let longest = 1, flexible = false;
    for (let k = 0; k < itemCount; k++) {
      const item = items + k * GRID_ITEM, at = mem.readI32(item, field), wide = mem.readI32(item, field + 4);
      if (wide > 1) {
        if ((bitsIn(tracks, at, at + wide) & T_FLEX) !== 0) flexible = true; else if (wide > longest) longest = wide;
        continue;
      }
      const track = tracks + at * TRACK, bits = mem.readI32(track, TR_BITS), limit = mem.readI32(track, TR_LIMIT), small = mem.readI32(item, GI_SMALL), most = mem.readI32(item, GI_MOST);
      if ((bits & T_MIN_ANY) !== 0) {
        const least = leastOf(item, tracks, at, at + 1, gap), max = mem.readI32(track, TR_MAX), cap = max > FIT_CONTENT ? max : limit;
        const need = (bits & T_MIN_MOST) !== 0 ? most : (bits & T_MIN_SMALL) !== 0 ? small : intrinsic ? Math.max(least, small < cap ? small : cap) : least;
        if (need > mem.readI32(track, TR_BASE)) mem.writeI32(track, TR_BASE, need);
      }
      if ((bits & T_MAX_ANY) !== 0) {
        const wanted = (bits & T_MAX_SMALL) !== 0 ? small : most < limit ? most : limit, now = mem.readI32(track, TR_GROWTH);
        if (now === NO_LIMIT || wanted > now) mem.writeI32(track, TR_GROWTH, wanted);
      }
    }
    for (let i = 0; i < count; i++) { const track = tracks + i * TRACK; if (mem.readI32(track, TR_GROWTH) < mem.readI32(track, TR_BASE)) mem.writeI32(track, TR_GROWTH, mem.readI32(track, TR_BASE)); }
    for (let span = 2; span <= longest; span++) growFor(tracks, count, items, itemCount, field, gap, span, false, intrinsic);
    if (flexible) growFor(tracks, count, items, itemCount, field, gap, 0, true, intrinsic);
  }
  for (let i = 0; i < count; i++) { const track = tracks + i * TRACK; if (mem.readI32(track, TR_GROWTH) === NO_LIMIT) mem.writeI32(track, TR_GROWTH, mem.readI32(track, TR_BASE)); }
  if (room === AUTO) for (let i = 0; i < count; i++) mem.writeI32(tracks, i * TRACK + TR_BASE, mem.readI32(tracks, i * TRACK + TR_GROWTH));
  else if (room >= 0) maximize(tracks, count, room - tracksSize(tracks, count, gap));
  if ((all & T_FLEX) !== 0 && room !== MIN_CONTENT) {
    let one = 0;
    if (room >= 0) one = sizeOfFr(tracks, 0, count, room - gapsIn(tracks, 0, count, gap));
    else {
      for (let i = 0; i < count; i++) {
        const track = tracks + i * TRACK, fr = mem.readF32(track, TR_FR);
        if (fr >= 0) one = Math.max(one, mem.readI32(track, TR_BASE) / (fr > 1 ? fr : 1));
      }
      for (let k = 0; k < itemCount; k++) {
        const item = items + k * GRID_ITEM, from = mem.readI32(item, field), end = from + mem.readI32(item, field + 4);
        if ((bitsIn(tracks, from, end) & T_FLEX) !== 0) one = Math.max(one, sizeOfFr(tracks, from, end, mem.readI32(item, GI_MOST) - gapsIn(tracks, from, end, gap)));
      }
    }
    // What is cut from a track goes to the next one.
    let cut = 0;
    for (let i = 0; i < count; i++) {
      const track = tracks + i * TRACK;
      if ((mem.readI32(track, TR_BITS) & T_FLEX) === 0) continue;
      const share = one * mem.readF32(track, TR_FR) + cut, size = whole(share);
      if (size < mem.readI32(track, TR_BASE)) continue;
      mem.writeI32(track, TR_BASE, size);
      cut = Math.max(0, share - size);
    }
  }
  if (!stretch || room < 0 || (all & T_STRETCH) === 0) return;
  let open = 0;
  for (let i = 0; i < count; i++) if ((mem.readI32(tracks, i * TRACK + TR_BITS) & T_STRETCH) !== 0) open += 1;
  let free = Math.max(0, room - tracksSize(tracks, count, gap));
  for (let i = 0; i < count; i++) {
    const track = tracks + i * TRACK;
    if ((mem.readI32(track, TR_BITS) & T_STRETCH) === 0) continue;
    const part = (free / open) | 0;
    mem.writeI32(track, TR_BASE, mem.readI32(track, TR_BASE) + part);
    free -= part;
    open -= 1;
  }
}
// What is left goes to every track alike, until each is at its limit.
function maximize(tracks: number, count: number, free: number): void {
  let left = free;
  while (left > 0) {
    let open = 0;
    for (let i = 0; i < count; i++) if (mem.readI32(tracks, i * TRACK + TR_GROWTH) > mem.readI32(tracks, i * TRACK + TR_BASE)) open += 1;
    if (open === 0) return;
    // Those that fill up before the others first. Then each takes its part of what is still left.
    const share = (left / open) | 0;
    let filled = false;
    for (let i = 0; i < count; i++) {
      const track = tracks + i * TRACK, base = mem.readI32(track, TR_BASE), room = mem.readI32(track, TR_GROWTH) - base;
      if (room <= 0 || room >= share) continue;
      mem.writeI32(track, TR_BASE, base + room);
      left -= room;
      filled = true;
    }
    for (let i = 0; i < count && !filled; i++) {
      const track = tracks + i * TRACK, base = mem.readI32(track, TR_BASE), room = mem.readI32(track, TR_GROWTH) - base;
      if (room <= 0) continue;
      const part = (left / open) | 0, add = room < part ? room : part;
      mem.writeI32(track, TR_BASE, base + add);
      left -= add;
      open -= 1;
    }
  }
}

// Where each track starts. SPREAD: from the end of one to the start of the next.
export function placeTracks(tracks: number, count: number, start: number, spread: number): void {
  let at = start;
  for (let i = 0; i < count; i++) {
    const track = tracks + i * TRACK;
    mem.writeI32(track, TR_AT, at);
    if ((mem.readI32(track, TR_BITS) & T_EMPTY) === 0) at += mem.readI32(track, TR_BASE) + spread;
  }
}
export function areaSize(tracks: number, from: number, span: number): number {
  const last = tracks + (from + span - 1) * TRACK;
  return mem.readI32(last, TR_AT) + mem.readI32(last, TR_BASE) - mem.readI32(tracks, from * TRACK + TR_AT);
}
