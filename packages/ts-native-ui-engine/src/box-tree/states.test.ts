// Presses and animations: an element with a state has to be what the same rules give it through a class.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { extendCustomEnv, parse } from "@meedwire/ts-native-ui-css";
import { jsx, signal, type UINode } from "@meedwire/ts-native-ui";
import { C_PADDING, CascadeValues, entriesFor, loadSheet, matchedRules, putRules } from "./cascade";
import { clearTree } from "./compose";
import { TRANSFORM, keepLooksIn, newLooks, transformTable } from "./looks";
import { useLetterCases } from "./letter-case";
import { StyleBook, firstStyle } from "./styles";
import {
  F_ATOMIC, F_INLINE, F_NONE, N_H, N_SPAN, N_STYLE, N_W, N_X, N_Y, NODE, PX, S_FILL, S_FLAGS, S_INK, S_LINES, S_OPACITY, S_PAINT, S_SIZE, S_TRANSFORM, STYLE, styleOf, styleTable,
} from "./tables";
import { P_ELEMENT, Tree, addressOf } from "./tree";

useLetterCases();

let seed = 1;
function random(n: number): number { seed = (seed * 48271) % 2147483647; return seed % n; }
function pick<T>(options: T[]): T { return options[random(options.length)]!; }
const classes = ["row", "col", "box", "in", "ib", "ink", "deep", "grow", "bold", "gone"];
const still = ".row{display:flex;gap:4px}.col{display:flex;flex-direction:column}.box{padding:5px;border:1px solid red}.in{display:inline}.ib{display:inline-block}.grow{flex:1}";
const pressed = ".ink:active{color:red;text-transform:uppercase}.col:active .in{text-transform:capitalize}.box:active{padding:9px;background:blue}.deep:active .box{border-width:3px}.deep:active>.row{flex-direction:column}.grow:active{flex:3;opacity:.5}.bold:active{font-weight:700;font-size:20px}"
  + ".in:not(.row):not(.col):active{display:block}.gone:not(.row):not(.col):active{display:none}.ib:not(:active){margin:3px}.row:active .in:active{color:green}.deep:active .in:not(.row):not(.col){display:block}";
const PLACES = ".row:first-child{margin-top:4px}.box:active:last-child{height:40px}";
const BESIDE = ".box:active + div{padding-left:11px}.deep:active ~ .in .box{color:blue}.ink:active ~ .bold{font-size:22px;width:70px}.row:not(:active) + .col{margin-top:3px}.grow:active + .ib > .box:last-child{display:none}";
// Boxes that the elements make. With `:is` the class that stands for a state says which elements they are in no more than the state does.
const MADE = ".box::before{content:'';display:block;height:7px}.ink:active::before{content:'pressed'}.deep::after{content:'deep ' attr(class)}.deep:active::after{content:none}.col:active>.in::before{content:'<';display:inline-block;padding:2px}"
  + ".grow::before{content:'a';position:absolute;top:0}.grow:active::before{content:'bc';position:static}.bold:active::after{content:'';flex:1;height:3px;background:blue}.box:active+div::after{content:'after a box'}.ib:last-child::before{content:'last';text-transform:uppercase}";
function book(css: string): StyleBook { return new StyleBook(loadSheet(parse(css), 400, 600), { width: 400, height: 600, rootFontSize: 16, time: 0 }); }

interface Shape { name: string; on: boolean; words: string; inside: Shape[] }
function shape(depth: number): Shape {
  const out: Shape = { name: pick(classes) + (random(2) === 0 ? " " + pick(classes) : ""), on: false, words: random(3) === 0 ? "some words " + random(100) : "", inside: [] };
  if (depth > 0) for (let i = random(4); i > 0; i--) out.inside.push(shape(depth - 1));
  return out;
}
function build(s: Shape, on: boolean): UINode {
  const children: UINode[] = s.inside.map((c) => build(c, on));
  if (s.words !== "") children.splice(s.name.length % (children.length + 1), 0, s.words);
  return jsx("div", { className: s.name + (on && s.on ? " on" : ""), onClick: () => {}, children });
}
function all(s: Shape, out: Shape[]): Shape[] { out.push(s); for (const c of s.inside) all(c, out); return out; }
function look(root: number): number[] {
  const out: number[] = [];
  let hidden = 0;
  for (let i = 0; i < mem.readI32(root, N_SPAN); i++) {
    const n = root + i * NODE, s = styleOf(n), flags = mem.readI32(s, S_FLAGS);
    if (hidden === 0 && (flags & F_NONE) !== 0) hidden = mem.readI32(n, N_SPAN);
    const none = hidden > 0 || ((flags & (F_INLINE | F_ATOMIC)) === F_INLINE && mem.readI32(n, N_W) <= 0);
    for (const at of [N_X, N_Y, N_W, N_H]) out.push(none ? 0 : mem.readI32(n, at));
    for (const at of [S_FILL, S_INK, S_LINES, S_PAINT, S_SIZE, S_OPACITY]) out.push(hidden > 0 ? 0 : mem.readI32(s, at));
    if (hidden > 0) hidden -= 1;
  }
  return out;
}

test("a state is what a class with its rules gives", () => {
  const wrong: string[] = [];
  let changes = 0;
  for (let t = 1; t <= 1000 && wrong.length < 5; t++) {
    seed = t * 6967;
    clearTree();
    const css = still + pressed + (t % 2 === 0 ? PLACES : "") + (t % 3 === 0 ? BESIDE : "") + (t > 600 ? MADE : ""), root = shape(3), shapes = all(root, []);
    const live = new Tree(book(css), 400, 600);
    live.mount(build(root, false));
    const places = live.places.filter((p) => p.kind === P_ELEMENT);
    expect(places.length).toBe(shapes.length);
    for (let step = 0; step < 5; step++) {
      const i = random(shapes.length), s = shapes[i]!, bit = s.on ? 0 : 2;
      s.on = !s.on;
      live.setState(places[i]!, bit, 2);
      live.layout();
      changes += 1;
    }
    const a = look(live.root);
    live.unmount();
    clearTree();
    const other = new Tree(book(css.split(":active").join(t > 600 ? ":is(.on)" : ".on")), 400, 600);
    other.mount(build(root, true));
    const b = look(other.root);
    let where = a.length === b.length ? "" : `length ${a.length} ${b.length}`;
    for (let i = 0; i < a.length && where === ""; i++) if (a[i] !== b[i]) where = `node ${Math.floor(i / 10)} field ${i % 10}: ${a[i]} ${b[i]}`;
    if (where !== "") wrong.push(`seed ${t}: ${where}`);
    other.unmount();
  }
  console.log(`${changes} states, ${wrong.length} wrong`);
  expect(wrong).toEqual([]);
});

test("an inline whose words are hidden by what is around it takes no room", () => {
  clearTree();
  const live = new Tree(book(".in{display:inline}.out:active .gone{display:none}"), 400, 600);
  live.mount(jsx("div", { className: "out", onClick: () => {}, children: jsx("div", { className: "in", children: jsx("div", { className: "in", children: jsx("b", { className: "gone", children: "words" }) }) }) }));
  const inline = live.root + 2 * NODE;
  expect(mem.readI32(inline, N_W)).toBeGreaterThan(0);
  live.setState(live.places.find((p) => p.kind === P_ELEMENT)!, 2, 2);
  live.layout();
  expect([mem.readI32(inline, N_W) <= 0, mem.readI32(inline + NODE, N_W) <= 0, mem.readI32(inline, N_H)]).toEqual([true, true, 0]);
  live.unmount();
});

test("an animation moves its element and nothing else, and goes on in the one that takes its place", () => {
  clearTree();
  const live = new Tree(book("@keyframes turn{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}@keyframes grow{from{height:10px;opacity:0}to{height:110px;opacity:1}}"
    + ".turn{width:20px;height:20px;border-radius:50%;animation:turn 1s linear infinite}.grow{animation:grow 100ms linear both}"), 400, 600);
  const text = signal("a"), App = (): UINode => jsx("div", { children: [jsx("div", { className: "turn", children: text.get() }), jsx("div", { className: "grow" }), "after"] });
  const root = live.mount(jsx(App, {})), at = (i: number): number => addressOf(live.moving[i]!.node);
  expect(live.moving.length).toBe(2);
  expect(live.tick(1000)).toBe(true);
  live.layout();
  const height = mem.readI32(root, N_H);
  expect(mem.readI32(at(1), N_H)).toBe(10 * PX);
  live.tick(1050);
  live.layout();
  expect(mem.readI32(at(1), N_H)).toBe(60 * PX);
  expect(mem.readF32(styleOf(at(1)), S_OPACITY)).toBeCloseTo(0.5);
  expect(mem.readI32(root, N_H)).toBe(height + 50 * PX);
  text.set("b");
  live.update();
  live.tick(1250);
  live.layout();
  expect(mem.readI32(at(1), N_H)).toBe(110 * PX);
  const turned = transformTable + mem.readI32(styleOf(at(0)), S_TRANSFORM) * TRANSFORM;
  expect(mem.readF32(turned, 0)).toBeCloseTo(0);
  expect(mem.readF32(turned, 4)).toBeCloseTo(1);
  const style = mem.readI32(at(0), N_STYLE);
  for (let i = 0; i < 500; i++) expect(live.tick(2000 + i * 16)).toBe(true);
  expect(mem.readI32(at(0), N_STYLE)).toBe(style);
  live.unmount();
});

test("each instant of an animation that only paints is what the whole style gives", () => {
  clearTree();
  const css = "@keyframes turn{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}@keyframes in{from{opacity:0;transform:translateY(20px) scale(.5)}40%{opacity:.8}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes pulse{0%{opacity:1}50%{opacity:.4}to{opacity:1}}"
    + "div{width:20px;height:20px;font-size:10px}.a{animation:turn 1s linear infinite;transform-origin:2px 1em}.b{animation:in 300ms ease-out 50ms}.c{animation:pulse 400ms infinite alternate}.d{animation:in 300ms both;opacity:.3!important}.e{animation:pulse 400ms;z-index:2;position:relative}";
  const names = ["a", "b", "c", "d", "e"], App = (): UINode => jsx("div", { children: names.map((name) => jsx("div", { className: name })) });
  const live = new Tree(book(css), 400, 600);
  live.mount(jsx(App, {}));
  const slow = names.map(() => newLooks()), out = names.map(() => firstStyle());
  let quick = 0;
  for (let time = 0; time < 900; time += 7) {
    live.tick(time);
    for (let i = 0; i < names.length; i++) {
      const place = live.moving[i]!, motion = place.motion!, n = addressOf(place.node);
      keepLooksIn(slow[i]!);
      live.book.styleAt(motion.kind, motion.parent, motion.matched, Math.min(time, motion.kind.style.until), out[i]!);
      keepLooksIn(0);
      if (motion.done) continue;
      const got = styleOf(n), want = styleTable + out[i]!.id * STYLE;
      // The text of a value has four digits, and a layer is only of what is not all there.
      if (Math.abs(mem.readF32(got, S_OPACITY) - 1) < 1e-4 && mem.readF32(got, S_OPACITY) !== 1) continue;
      for (let at = 0; at < STYLE; at += 4) if (at !== S_TRANSFORM && at !== S_OPACITY && mem.readI32(got, at) !== mem.readI32(want, at)) expect([names[i], time, at, mem.readI32(got, at)]).toEqual([names[i], time, at, mem.readI32(want, at)]);
      const one = mem.readI32(got, S_TRANSFORM), other = mem.readI32(want, S_TRANSFORM);
      expect(one === 0).toBe(other === 0);
      for (let at = 0; at < 40; at += 4) expect(mem.readF32(transformTable + one * TRANSFORM, at)).toBeCloseTo(mem.readF32(transformTable + other * TRANSFORM, at), 3);
      expect(mem.readF32(got, S_OPACITY)).toBeCloseTo(mem.readF32(want, S_OPACITY), 3);
      if (live.repaint(place, motion, time)) quick += 1;
    }
  }
  expect(quick).toBeGreaterThan(300);
  live.unmount();
});
test("the declarations of a rule are read when it first matches, not with the sheet", () => {
  const sheet = loadSheet(parse(".a{color:red}.b{width:1px;height:2px}.c{margin:0 auto}"), 360, 700), all = [...sheet.buckets.values()].flat();
  expect(all.map((one) => one.rule.entries === undefined)).toEqual([true, true, true]);
  const [matched] = matchedRules(sheet, { tagName: "div", id: "", className: "b", parent: undefined });
  expect(entriesFor(matched!).length).toBe(2);
  expect(all.filter((one) => one.rule.entries !== undefined).length).toBe(1);
});
test("a declaration with var() is resolved once for each environment, and not for each kind of element", () => {
  const sheet = loadSheet(parse(".a{padding:var(--gap) 1px}"), 360, 700), values = new CascadeValues();
  const [rule] = matchedRules(sheet, { tagName: "div", id: "", className: "a", parent: undefined }), one = extendCustomEnv(0, ["--gap"], ["4px"]), other = extendCustomEnv(0, ["--gap"], ["9px"]);
  const width = (env: number): unknown => { values.clear(); putRules(values, [rule!], env); const v = values.get(C_PADDING); return v?.kind === "length" ? v.value : v; };
  expect(width(one)).toBe(4);
  const said = rule!.entries![0]!.said;
  expect(said).toBeDefined();
  expect(width(one)).toBe(4);
  expect(rule!.entries![0]!.said).toBe(said);
  expect(width(other)).toBe(9);
  expect(width(one)).toBe(4);
});
