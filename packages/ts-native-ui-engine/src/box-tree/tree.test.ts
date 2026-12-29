// Random apps of signals and components: after each change the live page has to be what mounting the same state gives.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { computed, effect, jsx, signal, type Signal, type UINode } from "@meedwire/ts-native-ui";
import { loadSheet } from "./cascade";
import { clearTree, nodeEnd } from "./compose";
import { StyleBook } from "./styles";
import { F_ATOMIC, F_INLINE, F_NONE, N_H, N_SPAN, N_STYLE, N_TEXT, N_UP, N_W, N_X, N_Y, NODE, S_FLAGS, styleOf } from "./tables";
import { boxesArranged } from "./layout";
import { candidatesSeen, placesLooked, Tree } from "./tree";

let seed = 1;
function random(n: number): number { seed = (seed * 48271) % 2147483647; return seed % n; }
function pick<T>(options: T[]): T { return options[random(options.length)]!; }
const words = ["a", "the", "long", "word", "sentence", "of", "seven", "extraordinarily"];
const phrase = (): string => { let t = ""; for (let i = random(6); i >= 0; i--) t += pick(words) + (i > 0 ? " " : ""); return t; };
const PLAIN = ".row{display:flex;gap:4px}.col{display:flex;flex-direction:column}.box{padding:5px;border:1px solid red}.in{display:inline}.ib{display:inline-block;width:50%}.abs{position:absolute;top:2px;right:3px}"
  + ".rel{position:relative;min-height:20px}.half{width:50%}.grow{flex:1}.none{display:none}.big{font-size:22px}.low{margin:7px 0}.row .big{font-size:10px}";
const PLACES = PLAIN + ".box:first-child{margin-left:9px}.row:last-child{padding-top:3px}.big + .low{height:33px}.col:nth-child(2n){width:120px}.box:only-child{width:80px}.rel:empty{height:44px}.low ~ .in{display:block}.box:nth-child(even of .big){margin-top:7px}b:first-of-type{padding-left:2px}.box:nth-of-type(3){border-top:1px solid red}";
const classes = ["row", "col", "box", "in", "ib", "abs", "rel", "half", "grow", "none", "big", "low"];

// The state of the app, apart from the signals of each mount.
interface Shape { kind: number; name: string; other: string; words: string; state: number; inside: Shape[] }
const T_TEXT = 0, T_ELEMENT = 1, T_SIGNAL = 2, T_COMPONENT = 3, T_CLASS = 4, T_LIST = 5, T_LOCAL = 6;
function shape(depth: number): Shape {
  const kind = depth === 0 ? pick([T_TEXT, T_TEXT, T_SIGNAL, T_LOCAL]) : pick([T_TEXT, T_ELEMENT, T_ELEMENT, T_ELEMENT, T_SIGNAL, T_SIGNAL, T_COMPONENT, T_COMPONENT, T_CLASS, T_LIST, T_LOCAL]);
  const out: Shape = { kind, name: pick(classes) + (random(4) === 0 ? " " + pick(classes) : ""), other: pick(classes), words: phrase(), state: random(4), inside: [] };
  if (depth > 0 && kind !== T_TEXT && kind !== T_LOCAL) for (let i = random(4); i >= 0; i--) out.inside.push(shape(depth - 1));
  return out;
}
type Knob = { shape: Shape; state: Signal<number> };
let runs = 0;
function build(root: Shape): { app: UINode; knobs: Knob[] } {
  const knobs: Knob[] = [];
  const knob = (s: Shape): Signal<number> => { const state = signal(s.state); knobs.push({ shape: s, state }); return state; };
  const Component = (p: { state: Signal<number>; name: string; children?: UINode }): UINode => {
    runs += 1;
    const n = p.state.get();
    return n === 0 ? null as unknown as UINode : jsx("div", { className: p.name, children: n === 1 ? ["only ", p.children as UINode] : n === 2 ? "none" : p.children });
  };
  const Quiet = (p: { name: string; children?: UINode }): UINode => { runs += 1; return jsx("div", { className: p.name, children: p.children }); };
  const all = (s: Shape): UINode[] => s.inside.map(make);
  const make = (s: Shape): UINode => {
    switch (s.kind) {
      case T_TEXT: return s.words;
      case T_ELEMENT: return jsx("div", { className: s.name, children: all(s) });
      case T_CLASS: { const state = knob(s); return jsx("div", { className: computed(() => state.get() % 2 === 0 ? s.name : s.other), children: all(s) } as never); }
      case T_LOCAL: { const state = knob(s); return computed(() => state.get() === 0 ? "" : state.get() === 1 ? state.get() : s.words + " " + state.get()) as unknown as UINode; }
      case T_SIGNAL: {
        const state = knob(s), inside = all(s), whole = jsx("div", { className: s.name, children: inside });
        return computed(() => { const n = state.get(); return n === 0 ? null : n === 1 ? inside[0] : n === 2 ? whole : inside; }) as unknown as UINode;
      }
      case T_LIST: {
        const state = knob(s), rows = all(s);
        return jsx("div", { className: s.other, children: computed(() => { const n = state.get(); return rows.map((_, i) => rows[(i + n) % rows.length]).slice(0, 1 + n).map((r, i) => jsx(Quiet as never, { name: s.name, children: [i, r] } as never)); }) as unknown as UINode });
      }
      default: { const state = knob(s), inside = all(s); return jsx((s.words.length % 3 === 0 ? Quiet : Component) as never, { state, name: s.name, children: inside } as never); }
    }
  };
  return { app: make(root), knobs };
}
function look(root: number, count: number): number[] {
  const out: number[] = [];
  let hidden = 0;
  for (let i = 0; i < count; i++) {
    const n = root + i * NODE;
    if (hidden === 0 && (mem.readI32(styleOf(n), S_FLAGS) & F_NONE) !== 0) hidden = mem.readI32(n, N_SPAN);
    out.push(mem.readI32(n, N_SPAN), mem.readI32(n, N_UP), mem.readI32(n, N_STYLE), mem.readI32(n, N_TEXT) !== 0 ? 1 : 0);
    // Nothing inside a hidden box has a position.
    // Nor has an inline without lines.
    const none = hidden > 0 || ((mem.readI32(styleOf(n), S_FLAGS) & (F_INLINE | F_ATOMIC)) === F_INLINE && mem.readI32(n, N_W) <= 0);
    for (const at of [N_X, N_Y, N_W, N_H]) out.push(none ? 0 : mem.readI32(n, at));
    if (hidden > 0) hidden -= 1;
  }
  return out;
}

function trial(css: string, trials: number): { wrong: string[]; changes: number; kept: number } {
  const wrong: string[] = [];
  let changes = 0, kept = 0;
  for (let t = 1; t <= trials && wrong.length < 5; t++) {
    seed = t * 7919;
    clearTree();
    const book = new StyleBook(loadSheet(parse(css), 400, 600), { width: 400, height: 600, rootFontSize: 16, time: 0 });
    const root: Shape = { kind: T_ELEMENT, name: "col", other: "", words: "", state: 0, inside: [shape(3), shape(3), shape(2)] };
    const live = new Tree(book, 400, 600), { app, knobs } = build(root);
    live.mount(app);
    for (let step = 0; step < 6 && knobs.length > 0; step++) {
      for (let k = random(5) === 0 ? 7 : random(3); k >= 0; k--) { const { shape: s, state } = pick(knobs); s.state = random(4); state.set(s.state); }
      runs = 0;
      live.update();
      const ran = runs, fresh = new Tree(book, 400, 600), again = build(root);
      runs = 0;
      fresh.mount(again.app);
      kept += runs - ran;
      changes += 1;
      const count = mem.readI32(live.root, N_SPAN), other = mem.readI32(fresh.root, N_SPAN);
      let where = "";
      if (count !== other) where = `span ${count} ${other}`;
      else {
        const a = look(live.root, count), b = look(fresh.root, count);
        for (let i = 0; i < a.length && where === ""; i++) if (a[i] !== b[i]) where = `node ${i >> 3} field ${i & 7}: ${a[i]} ${b[i]}`;
        const p = live.places, q = fresh.places;
        if (where === "" && p.length !== q.length) where = `places ${p.length} ${q.length}`;
        for (let i = 0; i < p.length && where === ""; i++) if (p[i]!.kind !== q[i]!.kind || p[i]!.count !== q[i]!.count || p[i]!.node - p[0]!.node !== q[i]!.node - q[0]!.node) where = `place ${i}`;
      }
      fresh.unmount();
      if (nodeEnd() !== live.root + mem.readI32(live.root, N_SPAN) * NODE) where = "end";
      if (where !== "") { wrong.push(`seed ${t} step ${step}: ${where}`); break; }
    }
    live.unmount();
  }
  return { wrong, changes, kept };
}

test("a live page is what mounting its state gives", () => {
  const { wrong, changes, kept } = trial(PLAIN, 1500);
  console.log(`${changes} updates, ${kept} component runs saved, ${wrong.length} wrong`);
  expect(wrong).toEqual([]);
});
test("the same with rules about places", () => {
  const { wrong, changes, kept } = trial(PLACES, 700);
  console.log(`${changes} updates with places, ${kept} component runs saved, ${wrong.length} wrong`);
  expect(wrong).toEqual([]);
});
test("the same with boxes that the elements make", () => {
  const made = ".box::before{content:'';display:block;height:7px}.big::after{content:'the end';display:block}.grow::before{content:'<' attr(class)}.none::before{content:'x'}.row>.low::after{content:'low';padding:3px}.rel::before{content:'';position:absolute;inset:0}.in::after{content:'!'}";
  for (const css of [PLAIN + made.replace(" attr(class)", ""), PLACES + made + ".box:first-child::before{height:11px}.big + .low::before{content:'beside'}.rel:empty::after{content:'nothing'}"]) {
    const { wrong, changes, kept } = trial(css, 400);
    console.log(`${changes} updates with boxes, ${kept} component runs saved, ${wrong.length} wrong`);
    expect(wrong).toEqual([]);
  }
});
test("another screen costs its components, not each against all of the old ones", () => {
  // Every component of the old screen counts how often it is asked for its props; both screens use the same functions.
  let asked = 0;
  const beat = signal(0), shown = signal(0), COUNT = 60;
  const kinds = [0, 1, 2].map((n) => (p: { word: string }): UINode => jsx("div", { className: n === 0 ? "box" : "low", children: p.word + String(beat.get()) }));
  const screenOf = (turn: number): UINode => {
    const out: UINode[] = [];
    for (let i = 0; i < COUNT; i++) {
      const props = { get word(): string { asked += 1; return turn < 2 ? "s" + String(turn) + " " + String(i) : String(i); } };
      out.push(jsx(kinds[i % 3] as never, props as never));
    }
    return jsx("div", { children: out });
  };
  const app = computed(() => screenOf(shown.get())) as unknown as UINode, tree = new Tree(new StyleBook(loadSheet(parse(PLAIN), 400, 600), { width: 400, height: 600, rootFontSize: 16, time: 0 }), 400, 600);
  tree.mount(app);
  asked = 0;
  shown.set(1);
  tree.update();
  // Written once, and told apart from the old ones without comparing pair by pair.
  expect(asked).toBeLessThan(COUNT * 8);
  tree.unmount();
});

// The rows of a real list are given objects and functions, and have parts that are alike in all of them.
test("the same for a list in place of another, whatever its rows are given", () => {
  let asked = 0;
  const beat = signal(0), press = (): void => {};
  const Part = (p: { name: string; onPress: () => void }): UINode => jsx("div", { className: "box", children: p.name + String(beat.get()) });
  const Row = (p: { item: { name: string }; onPress: () => void; children: UINode }): UINode => { beat.get(); return jsx("div", { className: "row", children: [p.item.name, p.children, jsx(Part, { name: "open", onPress: press })] }); };
  const rowsOf = (count: number, tag: string): UINode[] => Array.from({ length: count }, (_, i) => {
    const item = { name: tag + String(i) }, props = { get item(): { name: string } { asked += 1; return item; }, onPress: (): void => {}, children: jsx(Part, { name: "same", onPress: press }) };
    return jsx(Row as never, props as never);
  });
  const cost = (count: number, turn: (rows: UINode[]) => UINode[]): number => {
    const rows = signal<UINode[]>(rowsOf(count, "a")), tree = treeOf(jsx("div", { children: rows as unknown as UINode }));
    asked = 0;
    const seen = candidatesSeen;
    rows.set(turn(rows.get()));
    tree.update();
    const total = asked + candidatesSeen - seen;
    tree.unmount();
    return total;
  };
  const turns: [string, (rows: UINode[]) => UINode[]][] = [["others", (rows) => rowsOf(rows.length, "b")], ["the other way round", (rows) => [...rows].reverse()], ["one more", (rows) => [...rowsOf(1, "c"), ...rows]]];
  for (const [name, turn] of turns) {
    const few = cost(50, turn), many = cost(400, turn);
    expect(many, name + ": " + String(few) + " for 50 rows, " + String(many) + " for 400").toBeLessThanOrEqual(few * 8 + 20);
  }
});

// What is said of a place that left cannot be heard by the one that got its number: an element has no nodes of its own to replace, and came twice.
const button = (id: string): UINode => jsx("button", { id, onClick: () => {}, children: id });
const treeOf = (app: UINode): Tree => { const tree = new Tree(new StyleBook(loadSheet(parse(PLAIN)), 400, 800), 400, 800); tree.mount(app); return tree; };
const nodesOf = (tree: Tree): number => mem.readI32(tree.root, N_SPAN);
test("a page that closes with something changed says nothing to the next one", () => {
  const said = signal("a"), Reader = (): UINode => jsx("div", { children: said.get() });
  const first = treeOf(jsx("div", { children: [jsx(Reader, {}), jsx(Reader, {}), jsx(Reader, {})] }));
  said.set("b");
  first.unmount();
  const second = treeOf(jsx("div", { children: [button("one"), button("two"), button("three")] })), nodes = nodesOf(second);
  second.update();
  const after = nodesOf(second);
  second.unmount();
  expect(after).toBe(nodes);
});
test("neither does a place that leaves in the frame in which it changed", () => {
  const turn = signal(0), said = signal(0);
  const Says = (): UINode => { const now = turn.get(); effect(() => said.set(now)); return "says"; };
  const Reader = (): UINode => jsx("div", { children: said.get() });
  const Leaves = (): UINode => turn.get() === 0 ? jsx(Reader, {}) : null;
  const Comes = (): UINode => turn.get() === 0 ? null : button("new");
  const tree = treeOf(jsx("div", { children: [jsx(Says, {}), jsx(Leaves, {}), jsx(Comes, {})] }));
  turn.set(1);
  tree.update();
  const live = nodesOf(tree);
  tree.unmount();
  const again = treeOf(jsx("div", { children: [jsx(Says, {}), jsx(Leaves, {}), jsx(Comes, {})] })), made = nodesOf(again);
  again.unmount();
  expect(live).toBe(made);
});
test("one component among many costs that one, and who is around runs before who is inside", () => {
  clearTree();
  const book = new StyleBook(loadSheet(parse(".scrolls{height:20px;overflow:auto}.tall{height:90px}")), 800, 600), ran: string[] = [];
  const counts = Array.from({ length: 300 }, () => signal(0)), outer = signal(0), inner = signal(0);
  const Row = (p: { at: number }): UINode => { const count = counts[p.at]!.get(); ran.push("row " + p.at); return jsx("div", { className: p.at === 7 ? "scrolls" : "", onClick: () => count, children: jsx("div", { className: "tall", children: "row " + count }) }); };
  const Inner = (): UINode => { ran.push("inner " + inner.get()); return jsx("b", { children: "in" }); };
  const Outer = (): UINode => { ran.push("outer " + outer.get()); return jsx(Inner, {}); };
  const tree = new Tree(book, 800, 600);
  tree.mount(jsx("div", { children: [...counts.map((_, at) => jsx(Row, { at })), jsx(Outer, {})] }));
  tree.update();
  const places = tree.places, looked = placesLooked;
  ran.length = 0;
  counts[150]!.set(1);
  tree.update();
  expect(ran).toEqual(["row 150"]);
  expect(placesLooked - looked).toBe(1);
  expect(tree.places).toBe(places);
  // What is scrolled goes on, also when it is what changes.
  const scroller = (): (typeof places)[number] => tree.places.find((place) => place.element !== undefined && place.element.className === "scrolls")!;
  tree.scrollTo(scroller(), 0, 30);
  counts[8]!.set(1);
  tree.update();
  counts[7]!.set(1);
  tree.update();
  expect(tree.scrolled.map((place) => [place === scroller(), place.y > 0])).toEqual([[true, true]]);
  ran.length = 0;
  inner.set(1);
  outer.set(1);
  tree.update();
  expect(ran[0]).toBe("outer 1");
  tree.unmount();
});
test("a component written again as tall as it was does not lay out those beside it", () => {
  clearTree();
  const book = new StyleBook(loadSheet(parse(".list{padding:4px}.row{margin:3px 0;padding:1px;height:20px}.free{padding:1px}")), 300, 600);
  const counts = Array.from({ length: 200 }, () => signal(0));
  const Row = (p: { at: number; name: string }): UINode => { const n = counts[p.at]!.get(); return jsx("div", { className: p.name, children: n > 90 ? [jsx("i", { children: "tall" }), jsx("div", { children: "er" })] : "row " + n }); };
  const page = (): UINode => jsx("div", { className: "list", children: counts.map((_, at) => jsx(Row, { at, name: at % 2 === 0 ? "row" : "free" })) });
  const live = new Tree(book, 300, 600), whole = new Tree(book, 300, 600);
  live.mount(page());
  const costs: number[] = [], change = (at: number, to: number): void => { counts[at]!.set(to); const before = boxesArranged; live.update(); costs.push(boxesArranged - before); };
  const boxes = (tree: Tree): number[] => { const out: number[] = []; for (let n = tree.root; n < tree.root + mem.readI32(tree.root, N_SPAN) * NODE; n += NODE) out.push(mem.readI32(n, N_X), mem.readI32(n, N_Y), mem.readI32(n, N_W), mem.readI32(n, N_H)); return out; };
  change(100, 1);
  change(101, 2);
  change(100, 99);
  expect(costs.every((cost) => cost <= 4)).toBe(true);
  // It is taller now, and what is under it goes down.
  change(101, 99);
  change(101, 3);
  const seen = boxes(live);
  live.unmount();
  whole.mount(page());
  expect(seen).toEqual(boxes(whole));
  whole.unmount();
});
