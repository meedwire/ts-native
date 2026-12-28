// For tests: does things to a page as a person would, and after each one asks whether it is what the same state gives from the start.
// The drawing is compared quad by quad and touches point by point.
import { mem } from "native:mem";
import type { Stylesheet } from "@meedwire/ts-native-ui-css";
import type { UINode } from "@meedwire/ts-native-ui";
import { ntuiInputDisplayText, ntuiInputModelReset } from "../input/text-editing";
import { clearTree } from "./compose";
import { reserveRegion } from "./memory";
import { pagePosition } from "./out-of-flow";
import { clearScrolls, M_CLIP, MATRIX, matrixTable, Q_BITS, Q_GROUP, Q_LINE, Q_SHADOW, QUAD, S_MATRIX, S_ROUND, SPACE, spaceTable } from "./paint";
import { KEY_BACKSPACE, KEY_ENTER, KEY_TAB, POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import type { StyleBook } from "./styles";
import { N_H, N_SPAN, N_TEXT, N_W, N_X, N_Y, NODE, PX } from "./tables";
import { textContent } from "./text";
import { P_ELEMENT, P_LIST, addressOf, type Place } from "./tree";

const ROOM = 20000, quads = reserveRegion(ROOM * QUAD);
export type Act = { what: "tap" | "point" | "hold" | "wheel" | "across" | "throw" | "hover" | "type" | "key" | "size" | "leave" | "wait"; a: number; b: number; c: number };
// GO: to another page, instead of waiting.
export interface Site { app: UINode; sheet: Stylesheet; reset(): void; go?: (a: number) => string }
const SIZES: [number, number][] = [[411, 860], [411, 860], [320, 560], [860, 411], [700, 1000]], WORDS = ["a", "ana@", "Rua das Flores, 12", "9", "87654321", "extraordinariamente "], KEYS = [KEY_BACKSPACE, KEY_ENTER, KEY_TAB, KEY_BACKSPACE];

let seed = 1;
function random(n: number): number { seed = (seed * 48271) % 2147483647; return seed % n; }
const KINDS: Act["what"][] = ["tap", "tap", "tap", "tap", "tap", "tap", "point", "hold", "wheel", "wheel", "across", "throw", "hover", "type", "type", "type", "key", "size", "leave", "wait"];
export function acts(from: number, count: number): Act[] {
  seed = from * 7919 + 1;
  for (let i = 0; i < 3; i++) random(2);
  const out: Act[] = [];
  for (let i = 0; i < count; i++) out.push({ what: KINDS[random(KINDS.length)]!, a: random(1000), b: random(1000), c: random(1000) });
  return out;
}

// The kinds of elements are known to one style book at a time: the second page takes that of the first.
let sharedBook: StyleBook | undefined;
class SecondScreen extends Screen { override bookFor(width: number, height: number): StyleBook { return sharedBook ?? super.bookFor(width, height); } }

interface Seen { picture: number[][]; touches: number[]; names: string[]; words: string[] }
export class Visit {
  screen: Screen;
  clock = 1000;
  site: Site;
  // LIVE: a page that is already there, at an instant of its own.
  constructor(site: Site, live?: Screen, now = 1000) {
    this.site = site;
    this.clock = now;
    if (live !== undefined) { this.screen = live; return; }
    ntuiInputModelReset();
    site.reset();
    this.screen = new Screen(site.app, site.sheet, 411, 860, 2.625);
    this.rest();
  }
  close(): void {
    this.screen.setFocus(undefined, false);
    this.screen.tree.unmount();
    // Hundreds of pages, each with its own style book.
    clearTree();
    ntuiInputModelReset();
  }
  frame(after: number): void { this.clock += after; if (this.screen.frame(this.clock)) this.screen.paint(quads, ROOM); }
  // Until nothing goes on by itself, but animations and carets.
  rest(): void { for (let i = 0; i < 4; i++) this.frame(16); for (let i = 0; i < 400 && this.screen.moving !== undefined; i++) this.frame(16); this.frame(100); this.frame(16); if (this.screen.barred.length > 0) this.frame(1000); }
  touch(x: number, y: number, held: number, mouse = false): void {
    this.screen.pointer(POINTER_DOWN, 1, x, y, this.clock, mouse);
    if (held > 40) { this.frame(16); this.frame(held); } else this.clock += held;
    this.screen.pointer(POINTER_UP, 1, x, y, this.clock, mouse);
  }
  targets(): Place[] {
    return this.screen.tree.places.filter((place) => place.kind === P_ELEMENT && place.element !== undefined
      && (place.element.props.onClick !== undefined || place.element.props.onPress !== undefined || place.element.tagName === "input" || place.element.tagName === "label"));
  }
  // What was done, in words.
  act(act: Act): string {
    const screen = this.screen, x = act.a * screen.width / 1000, y = act.b * screen.height / 1000;
    let said = act.what as string;
    if (act.what === "tap") {
      const all = this.targets(), place = all[act.a % Math.max(1, all.length)];
      if (place === undefined) return "nothing to tap";
      const n = addressOf(place.node), at = screen.tree.places[0]!;
      const tx = (pagePosition(screen.root, n, N_X) - at.x + mem.readI32(n, N_W) * (1 + act.b % 3) / 4) / PX, ty = (pagePosition(screen.root, n, N_Y) - at.y + mem.readI32(n, N_H) * (1 + act.c % 3) / 4) / PX;
      this.touch(tx, ty, 30);
      said = `tap ${place.element?.id || place.element?.className} "${wordsOf(place)}" at ${tx.toFixed(1)} ${ty.toFixed(1)}`;
    } else if (act.what === "point") { this.touch(x, y, 30, act.c % 2 === 0); said = `point ${x.toFixed(1)} ${y.toFixed(1)}${act.c % 2 === 0 ? " mouse" : ""}`; }
    else if (act.what === "hold") { this.touch(x, y, 300); said = `hold ${x.toFixed(1)} ${y.toFixed(1)}`; }
    else if (act.what === "wheel") { screen.wheel(x, y, 0, act.c - 400); said = `wheel ${x.toFixed(1)} ${y.toFixed(1)} by ${act.c - 400}`; }
    else if (act.what === "across") { screen.wheel(x, y, act.c - 400, 0); said = `across ${x.toFixed(1)} ${y.toFixed(1)} by ${act.c - 400}`; }
    else if (act.what === "throw") {
      const far = act.c - 500;
      screen.pointer(POINTER_DOWN, 1, x, y, this.clock, false);
      for (let i = 1; i <= 10; i++) { this.clock += 8; screen.pointer(POINTER_MOVE, 1, x, y + far * i / 10, this.clock, false); if (i % 2 === 0) this.frame(0); }
      screen.pointer(POINTER_UP, 1, x, y + far, this.clock, false);
      said = `throw ${x.toFixed(1)} ${y.toFixed(1)} by ${far}`;
    } else if (act.what === "hover") { screen.pointer(POINTER_MOVE, 0, x, y, this.clock, true); said = `hover ${x.toFixed(1)} ${y.toFixed(1)}`; }
    else if (act.what === "type") {
      if (screen.focus === undefined) { const all = this.targets().filter((place) => place.element?.tagName === "input"), place = all[act.b % Math.max(1, all.length)]; if (place === undefined) return "no field"; screen.setFocus(place, true); screen.tellFocus(); }
      screen.insert(WORDS[act.a % WORDS.length]!);
      said = `type "${WORDS[act.a % WORDS.length]}" in ${screen.focus?.element?.id}`;
    } else if (act.what === "key") { screen.key(KEYS[act.a % KEYS.length]!, 0); said = `key ${KEYS[act.a % KEYS.length]}`; }
    else if (act.what === "size") { const [w, h] = SIZES[act.a % SIZES.length]!; screen.resize(w, h, 2.625); said = `size ${w} ${h}`; }
    else if (act.what === "wait" && this.site.go !== undefined) said = this.site.go(act.a);
    else if (act.what === "leave") { screen.setFocus(undefined, false); screen.tellFocus(); screen.hover(-1, -1); }
    this.rest();
    return said;
  }

  // What is different from the same page made now, "" = nothing.
  differs(): string {
    const live = this.screen;
    live.setFocus(undefined, false);
    live.tellFocus();
    // The bar shows while the mouse is on it, and nobody has the mouse in the other page.
    live.meetBar(0);
    this.rest();
    live.tree.endLeaving(true);
    live.tree.layout();
    const page = live.tree.places[0]!, x = page.x, y = page.y, seen: Seen = { picture: pictureOf(live), touches: touchesOf(live), names: namesOf(live), words: wordsSeen(live) };
    sharedBook = live.tree.book;
    const other = new SecondScreen(this.site.app, live.sheet, live.width, live.height, live.scale);
    other.tree.eager = undefined;
    let where = "it threw";
    try {
      where = live.tree.places.some((place) => place.kind === P_LIST) ? this.listsDiffer(other, seen) : this.pagesDiffer(other, seen);
    } finally {
      other.tree.unmount();
      clearScrolls();
      for (const place of live.tree.places) if (place.x !== 0 || place.y !== 0) live.tree.scrollTo(place, place.x, place.y);
      live.tree.scrollTo(page, x, y);
      live.changed();
      this.frame(16);
    }
    return where;
  }
  pagesDiffer(other: Screen, seen: Seen): string {
    const live = this.screen;
    let where = placesDiffer(live, other);
    if (where === "") where = nodesDiffer(live, other, false);
    if (where !== "") return where;
    this.sameState(other);
    where = nodesDiffer(live, other, true);
    if (where !== "") return where;
    where = picturesDiffer(seen.picture, pictureOf(other));
    if (where !== "") return where + "; " + boxesDiffer(live, other);
    const now = touchesOf(other);
    for (let i = 0; i < now.length; i++) if (now[i] !== seen.touches[i]) return `the touch at ${placeOf(live, i)} is for ${seen.touches[i]}, ${now[i]} as new; ${boxesDiffer(live, other)}`;
    return "";
  }
  // What a person did to it and the app does not know. How far things are scrolled is kept by node, for one page at a time.
  sameState(other: Screen): void {
    const live = this.screen, places = live.tree.places, all = other.tree.places;
    for (let i = 0; i < places.length; i++) {
      const from = places[i]!, to = all[i]!;
      if (from.checked !== undefined) other.check(to, from.checked);
      if (live.fields.includes(from)) other.tree.showField(to, ntuiInputDisplayText(from.field));
    }
    other.tree.layout();
    clearScrolls();
    for (let i = 0; i < places.length; i++) { const from = places[i]!; if (from.x !== 0 || from.y !== 0) other.tree.scrollTo(all[i]!, from.x, from.y); }
    if (places[0]!.x === 0 && places[0]!.y === 0) other.tree.scrollTo(all[0]!, 0, 0);
    other.frame(this.clock);
    for (let i = 0; i < places.length; i++) { const from = places[i]!.motion, to = all[i]!.motion; if (from !== undefined && to !== undefined) to.born = from.born; }
    if (live.hoverX >= 0) other.hover(live.hoverX, live.hoverY);
    other.meetBar(0);
    other.barred = [];
    other.barredAt = [];
    other.frame(this.clock);
  }
  // Which rows are written depends on the way a person went; what is seen does not.
  listsDiffer(other: Screen, seen: Seen): string {
    const live = this.screen, places = live.tree.places, moved = places.filter((place) => place.x !== 0 || place.y !== 0);
    for (const from of places) {
      const to = twin(from, places, other.tree.places);
      if (to === undefined) continue;
      if (from.checked !== undefined) other.check(to, from.checked);
      if (live.fields.includes(from)) other.tree.showField(to, ntuiInputDisplayText(from.field));
    }
    clearScrolls();
    // The rows for a place come after going there, and only then is there room to go further.
    for (let i = 0; i < 4; i++) {
      // What it measured where it opened is not known to the live one, which may never have been there.
      for (const from of places) {
        const rows = from.rows, to = twin(from, places, other.tree.places)?.rows;
        if (rows !== undefined && to !== undefined) { to.heights = { ...rows.heights, measured: rows.heights.measured.slice(), sums: rows.heights.sums.slice() }; to.width = rows.width; }
      }
      for (const from of moved) { const to = twin(from, places, other.tree.places); if (to !== undefined) other.tree.scrollTo(to, from.x, from.y); }
      other.tree.moved = true;
      other.tree.layout();
      other.changed();
      other.frame(this.clock);
    }
    for (const from of moved) { const to = twin(from, places, other.tree.places); if (to === undefined || to.y !== from.y || to.x !== from.x) return `${nameOf(from)} is scrolled to ${from.x} ${from.y}, ${to?.x} ${to?.y} as new`; }
    const where = picturesDiffer(seen.picture, pictureOf(other));
    if (where !== "") return where;
    const now = namesOf(other);
    for (let i = 0; i < now.length; i++) if (now[i] !== seen.names[i]) return `the touch at ${placeOf(live, i)} is for ${seen.names[i]}, ${now[i]} as new`;
    const words = wordsSeen(other);
    for (let i = 0; i < Math.max(words.length, seen.words.length); i++) if (words[i] !== seen.words[i]) return `it says "${seen.words[i]}", "${words[i]}" as new`;
    return "";
  }
}

// By name and turn, for a page whose lists have other rows written.
function twin(place: Place, from: Place[], to: Place[]): Place | undefined {
  const same = (other: Place): boolean => other.kind === place.kind && nameOf(other) === nameOf(place);
  return to.filter(same)[from.filter(same).indexOf(place)];
}
// Every node with its box and text, one a line.
export function outline(screen: Screen): string[] {
  const out: string[] = [];
  for (let i = 0; i < mem.readI32(screen.root, N_SPAN); i++) {
    const n = screen.root + i * NODE;
    out.push(`${around(screen, i)} ${FIELDS.map(([, at]) => mem.readI32(n, at) / PX).join(" ")} ${textContent[mem.readI32(n, N_TEXT)] ?? ""}`);
  }
  return out;
}

function wordsOf(place: Place): string {
  const first = addressOf(place.node), end = first + mem.readI32(first, N_SPAN) * NODE, out: string[] = [];
  for (let n = first; n < end && out.length < 3; n += NODE) { const text = mem.readI32(n, N_TEXT); if (text !== 0) out.push(textContent[text] ?? ""); }
  return out.join(" ").slice(0, 40);
}
function nameOf(place: Place): string { return place.element?.id || place.element?.className || "-"; }
// The nearest element with a place that holds a node, counted from the start of the page.
function around(screen: Screen, i: number): string {
  let name = "page";
  for (const place of screen.tree.places) { const at = (addressOf(place.node) - screen.root) / NODE; if (at <= i && i < at + mem.readI32(addressOf(place.node), N_SPAN) && place.element !== undefined) name = nameOf(place); }
  return name;
}
function placesDiffer(a: Screen, b: Screen): string {
  const mine = a.tree.places, other = b.tree.places;
  for (let i = 0; i < Math.min(mine.length, other.length); i++) {
    const from = mine[i]!, to = other[i]!, at = from.node - mine[0]!.node, as = to.node - other[0]!.node;
    if (from.kind !== to.kind || at !== as) return `place ${i} (${nameOf(from)}): kind ${from.kind} node ${at}, ${to.kind} ${as} as new`;
  }
  return mine.length === other.length ? "" : `${mine.length} places, ${other.length} as new`;
}
const FIELDS: [string, number][] = [["x", N_X], ["y", N_Y], ["width", N_W], ["height", N_H]];
function nodesDiffer(a: Screen, b: Screen, texts: boolean): string {
  const count = mem.readI32(a.root, N_SPAN), other = mem.readI32(b.root, N_SPAN);
  if (count !== other) return `${count} nodes, ${other} as new`;
  for (let i = 0; i < count; i++) {
    const n = a.root + i * NODE, o = b.root + i * NODE, t = textContent[mem.readI32(n, N_TEXT)] ?? "", u = textContent[mem.readI32(o, N_TEXT)] ?? "";
    if (mem.readI32(n, N_SPAN) !== mem.readI32(o, N_SPAN)) return `node ${i} in ${around(a, i)}: span ${mem.readI32(n, N_SPAN)}, ${mem.readI32(o, N_SPAN)} as new`;
    if (texts && t !== u) return `node ${i} in ${around(a, i)}: text "${t}", "${u}" as new`;
  }
  return "";
}
function boxesDiffer(a: Screen, b: Screen): string {
  const count = mem.readI32(a.root, N_SPAN);
  for (let i = 0; i < count; i++) for (const [name, at] of FIELDS) {
    const v = mem.readI32(a.root + i * NODE, at), w = mem.readI32(b.root + i * NODE, at);
    if (v !== w) return `node ${i} in ${around(a, i)}: ${name} ${v / PX}, ${w / PX} as new`;
  }
  return "";
}
// Each quad with its space and matrix, that are numbered as they come.
// What is painted out of sight, for what a shadow of it could reach, does not count: how far that is depends on the shadows of other pages.
function pictureOf(screen: Screen): number[][] {
  const count = screen.paint(quads, ROOM), out: number[][] = [];
  for (let i = 0; i < count; i++) {
    const q = quads + i * QUAD, bits = mem.readI32(q, Q_BITS), space = spaceTable + (bits >>> 16) * SPACE, matrix = matrixTable + mem.readF32(space, S_MATRIX) * MATRIX, row = [bits & 65535];
    if ((bits & 15) !== Q_SHADOW && matrix === matrixTable && outside(q, space)) continue;
    for (let at = 0; at < 16; at += 4) row.push(mem.readF32(q, at));
    for (let at = 16; at < Q_BITS; at += 4) row.push((bits & 15) === Q_GROUP && at === Q_LINE ? 0 : mem.readI32(q, at));
    // The bounds of a box that cut nothing of the quad do not count: a field that once had the focus has them, and a new one has not.
    const whole = (bits & 15) !== Q_SHADOW && matrix === matrixTable && inside(q, space);
    for (let at = 0; at < SPACE; at += 4) row.push(at === S_MATRIX || (whole && at < S_ROUND) ? 0 : mem.readF32(space, at));
    for (let at = 0; at < M_CLIP + 16; at += 4) row.push(mem.readF32(matrix, at));
    out.push(row);
  }
  return out;
}
function outside(q: number, clip: number): boolean {
  const x = mem.readF32(q, 0), y = mem.readF32(q, 4);
  return x >= mem.readF32(clip, 8) || y >= mem.readF32(clip, 12) || x + mem.readF32(q, 8) <= mem.readF32(clip, 0) || y + mem.readF32(q, 12) <= mem.readF32(clip, 4);
}
function inside(q: number, clip: number): boolean {
  const x = mem.readF32(q, 0), y = mem.readF32(q, 4);
  return x >= mem.readF32(clip, 0) && y >= mem.readF32(clip, 4) && x + mem.readF32(q, 8) <= mem.readF32(clip, 8) && y + mem.readF32(q, 12) <= mem.readF32(clip, 12);
}
function picturesDiffer(a: number[][], b: number[][]): string {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const at = a[i]!.findIndex((v, k) => v !== b[i]![k]);
    if (at >= 0) return `quad ${i} of ${a.length} (kind ${a[i]![0]! & 15}, ${a[i]!.slice(1, 5).map((v) => v.toFixed(1)).join(" ")}) field ${at}: ${a[i]![at]}, ${b[i]![at]} as new (${b[i]!.slice(1, 5).map((v) => v.toFixed(1)).join(" ")})`;
  }
  return a.length === b.length ? "" : `${a.length} quads, ${b.length} as new`;
}
const ACROSS = 14, DOWN = 30;
function pointOf(screen: Screen, i: number): [number, number] { return [(i % ACROSS + 0.37) * screen.width / ACROSS, (Math.floor(i / ACROSS) + 0.43) * screen.height / DOWN]; }
function placeOf(screen: Screen, i: number): string { const [x, y] = pointOf(screen, i); return x.toFixed(1) + " " + y.toFixed(1); }
function touchesOf(screen: Screen): number[] {
  const out: number[] = [];
  for (let i = 0; i < ACROSS * DOWN; i++) { const [x, y] = pointOf(screen, i), n = screen.at(x, y); out.push(n === 0 ? -1 : n - screen.tree.places[0]!.node); }
  return out;
}

function namesOf(screen: Screen): string[] {
  const first = addressOf(screen.tree.places[0]!.node), before = (first - screen.root) / NODE;
  return touchesOf(screen).map((i) => i < 0 ? "" : `${around(screen, i + before)} ${textContent[mem.readI32(first + i * NODE, N_TEXT)] ?? ""} ${mem.readI32(first + i * NODE, N_W)}`);
}
// The texts on the screen, with their places: there may be no font to draw them with here.
function wordsSeen(screen: Screen): string[] {
  const out: string[] = [];
  for (let i = 0; i < mem.readI32(screen.root, N_SPAN); i++) {
    const n = screen.root + i * NODE, text = mem.readI32(n, N_TEXT);
    if (text === 0) continue;
    const page = screen.tree.places[0]!, x = (pagePosition(screen.root, n, N_X) - page.x) / PX, y = (pagePosition(screen.root, n, N_Y) - page.y) / PX, w = mem.readI32(n, N_W) / PX, h = mem.readI32(n, N_H) / PX;
    const hit = screen.at(x + w / 2, y + h / 2);
    if (hit !== 0 && addressOf(hit) === n) out.push(`${textContent[text]} ${x} ${y} ${w} ${h}`);
  }
  return out;
}

// What is different in a page from the same one made now, "" = nothing. The field a person is in stays theirs.
export function firstDifferenceNow(live: Screen, app: UINode, sheet: Stylesheet, now: number): string {
  const focus = live.focus, why = new Visit({ app, sheet, reset: (): void => {} }, live, now).differs();
  if (focus !== undefined && !focus.gone) live.setFocus(focus, true);
  return why;
}

export interface Failure { why: string; steps: string[]; acts: Act[] }
function attempt(site: Site, all: Act[]): { why: string; at: number; steps: string[] } | undefined {
  const visit = new Visit(site), steps: string[] = [];
  let why = "", at = 0;
  try {
    for (; at < all.length && why === ""; at++) {
      try { steps.push(visit.act(all[at]!)); why = visit.differs(); } catch (error) { steps.push(all[at]!.what); why = "it threw: " + (error instanceof Error ? error.stack ?? "" : String(error)).slice(0, 700); }
    }
  } finally { try { visit.close(); } catch (_error) { why = why === "" ? "it threw when closed" : why; } }
  return why === "" ? undefined : { why, at, steps };
}
// The first difference that a sequence of acts brings, with the acts that are not needed for it taken out.
export function firstDifference(site: Site, all: Act[]): Failure | undefined {
  let found = attempt(site, all);
  if (found === undefined) return undefined;
  let left = all.slice(0, found.at);
  for (let again = true; again;) {
    again = false;
    for (let i = left.length - 2; i >= 0; i--) {
      const less = left.filter((_, k) => k !== i), next = attempt(site, less);
      if (next === undefined) continue;
      left = less.slice(0, next.at);
      found = next;
      i = Math.min(i, left.length - 1);
      again = true;
    }
  }
  return { why: found.why, steps: found.steps, acts: left };
}
