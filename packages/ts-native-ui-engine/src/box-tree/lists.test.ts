// A long list while it is scrolled: what is in view is always there, and what was in view moves as far as the person moved it.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { computed, jsx, signal, type UINode } from "@meedwire/ts-native-ui";
import { FlatList, ScrollView } from "@meedwire/ts-native-ui-react-native";
import { loadSheet } from "./cascade";
import { clearTree, nodeKinds } from "./compose";
import { StyleBook } from "./styles";
import { B_ELEMENT, F_NONE, N_BITS, N_H, N_SPAN, N_STYLE, N_UP, N_W, N_X, N_Y, NODE, PX, S_FLAGS, STYLE, styleTable } from "./tables";
import { addressOf, placesLooked, Tree, type Place } from "./tree";

const CSS = ".ntui-rn-view{display:flex;flex-direction:column;align-items:stretch;flex-shrink:0;position:relative;min-width:0;min-height:0;box-sizing:border-box}"
  + ".ntui-rn-scroll-y{overflow-x:hidden;overflow-y:auto}.view{height:600px;border-top:3px solid red}.gap{gap:6px;padding:11px 0 17px}.t0{height:20px}.t1{height:90px}.t2{height:56px}.t3{height:41.5px}.none{display:none}";
let seed = 7;
function random(n: number): number { seed = (seed * 48271) % 2147483647; return seed % n; }

function yOf(tree: Tree, node: number): number { let y = 0; for (let n = addressOf(node); n !== tree.root; n -= mem.readI32(n, N_UP) * NODE) y += mem.readI32(n, N_Y); return y / PX; }
function heightOf(kind: number): number { return [20, 90, 56, 41.5][kind]!; }

test("the rows in view are there, and stay where they are", () => {
  for (const gap of [0, 6]) {
    clearTree();
    const kinds = Array.from({ length: 700 }, () => random(4)), tall = signal(-1);
    const Row = (p: { i: number }): UINode => jsx("div", { id: "r" + p.i, className: computed(() => "t" + (tall.get() === p.i ? 1 : kinds[p.i])), onClick: () => {}, children: "row " + p.i } as never);
    const data = kinds.map((_, i) => ({ i }));
    const app = jsx(FlatList as never, { nativeID: "list", className: "view", contentContainerClassName: gap > 0 ? "gap" : "", data, keyExtractor: (item: { i: number }) => "k" + item.i, estimatedItemSize: 56, renderItem: (row: { item: { i: number } }) => jsx(Row as never, { i: row.item.i } as never) } as never);
    const tree = new Tree(new StyleBook(loadSheet(parse(CSS), 400, 700), { width: 400, height: 700, rootFontSize: 16, time: 0 }), 400, 700);
    tree.mount(app);
    const seen = (): Map<number, number> => {
      const out = new Map<number, number>();
      for (const p of tree.places) if (p.element?.id.startsWith("r") === true) out.set(Number(p.element.id.slice(1)), yOf(tree, p.node) - view().y / PX);
      return out;
    };
    const view = (): Place => tree.places.find((p) => p.element?.className.includes("view") === true)!;
    let most = 0;
    const check = (): void => {
      const rows = [...seen()].sort((a, b) => a[0] - b[0]);
      most = Math.max(most, rows.length);
      for (let k = 1; k < rows.length; k++) expect(rows[k]![1] - rows[k - 1]![1]).toBeCloseTo(heightOf(kinds[rows[k - 1]![0]]!) + gap, 2);
      const [first, top] = rows[0]!, [last, y] = rows[rows.length - 1]!;
      if (first > 0) expect(top).toBeLessThanOrEqual(3);
      if (last < 699) expect(y + heightOf(kinds[last]!) + gap).toBeGreaterThanOrEqual(600);
    };
    check();
    for (let step = 0; step < 400; step++) {
      const by = random(9) === 0 ? random(9000) - 4000 : random(260) - 90, before = seen(), at = view().y;
      const stopped = tree.scrollTo(view(), 0, at + by * PX);
      tree.settle();
      check();
      if (stopped || view().y === 0) continue;
      const after = seen();
      for (const [row, y] of before) if (after.has(row) && y > 3 && y < 600 && after.get(row)! < 600 && after.get(row)! > 3) expect(y - after.get(row)!).toBeCloseTo(by, 1);
    }
    // To the end and back.
    for (let i = 0; i < 40; i++) { tree.scrollTo(view(), 0, 1e9); tree.settle(); }
    const rows = seen(), total = kinds.reduce((sum, k) => sum + heightOf(k) + gap, 0) - gap + (gap > 0 ? 28 : 0);
    expect(rows.has(699)).toBe(true);
    expect(view().y / PX).toBeLessThanOrEqual(total + 40 * 700);
    // A scroll ends at a whole px, as in Chrome.
    expect(Math.abs(rows.get(699)! + heightOf(kinds[699]!) + (gap > 0 ? 17 : 0) - 600)).toBeLessThanOrEqual(0.5);
    expect(mem.readI32(addressOf(view().node), N_H)).toBe(600 * PX);
    expect(most).toBeLessThan(75);
    // A row that changes its height above what is seen does not move it.
    tree.scrollTo(view(), 0, 9000 * PX);
    for (let i = 0; i < 30; i++) tree.settle();
    expect(tree.waiting).toBe(false);
    const still = seen(), above = Math.min(...still.keys());
    kinds[above] = 1;
    tall.set(above);
    tree.update();
    const now = seen();
    for (const [row, y] of still) if (row > above + 12 && now.has(row) && y > 3 && y < 600) expect(now.get(row)!).toBeCloseTo(y, 1);
    tree.unmount();
  }
});

test("rules about places cost the rows that come and not the others, and count the rows that are not there", () => {
  const placed = ".row{height:40px}.row:nth-child(even){margin-left:5px}.row:first-child{height:50px}.row:last-child{height:60px}.other:first-child + .other ~ .b{color:red}";
  for (const [beside, even] of [["", "nth-child(even)"], [".mark + .row{padding-left:3px}", "nth-child(even)"], ["", "nth-of-type(even)"], ["", "nth-child(even of .row)"]] as const) {
    const places = placed.replace("nth-child(even)", even);
    clearTree();
    const Row = (p: { i: number }): UINode => jsx("div", { id: "r" + p.i, className: p.i % 7 === 3 ? "row mark" : "row", onClick: () => {}, children: jsx("b", { children: "row " + p.i } as never) } as never);
    const data = Array.from({ length: 700 }, (_, i) => ({ i }));
    const tree = new Tree(new StyleBook(loadSheet(parse(CSS + places + beside), 400, 700), { width: 400, height: 700, rootFontSize: 16, time: 0 }), 400, 700);
    tree.mount(jsx(FlatList as never, { nativeID: "list", className: "view", data, keyExtractor: (item: { i: number }) => "k" + item.i, estimatedItemSize: 40, renderItem: (row: { item: { i: number } }) => jsx(Row as never, { i: row.item.i } as never) } as never));
    const view = (): Place => tree.places.find((p) => p.element?.className.includes("view") === true)!;
    // The row before the first one there may not be known: that one is far above what is seen.
    const check = (): void => {
      let first = true;
      for (const p of tree.places) {
        if (p.element?.id.startsWith("r") !== true) continue;
        const i = Number(p.element.id.slice(1)), n = addressOf(p.node), at = [i, mem.readI32(n, N_X) / PX, mem.readI32(n, N_H) / PX, mem.readI32(n + NODE, N_X) / PX];
        expect(at).toEqual([i, i % 2 === 1 ? 5 : 0, i === 0 ? 50 : i === 699 ? 60 : 40, beside !== "" && i % 7 === 4 && (!first || at[3] === 3) ? 3 : 0]);
        first = false;
      }
    };
    check();
    const write = tree.composer.newNode.bind(tree.composer);
    let wrote = 0;
    tree.composer.newNode = (style, parent, bits) => { wrote += 1; return write(style, parent, bits); };
    for (let step = 0; step < 60; step++) {
      wrote = 0;
      tree.scrollTo(view(), 0, view().y + (step < 40 ? 40 : -40) * PX);
      tree.settle();
      // The two boxes around the rows, and at most three rows of two nodes and a text.
      expect(wrote).toBeLessThanOrEqual(2 + 3 * 3);
      check();
    }
    for (const y of [9000, 1e9, 1e9, 1e9, 4000, 0]) { tree.scrollTo(view(), 0, y * PX); for (let i = 0; i < 20; i++) tree.settle(); check(); }
    tree.unmount();
  }
});

test("a list that does not scroll by itself follows what scrolls around it, and the frames with nothing new look at no place", () => {
  clearTree();
  const total = 2000, kinds = Array.from({ length: total }, () => random(4));
  const Row = (p: { i: number }): UINode => jsx("div", { id: "r" + p.i, className: "t" + kinds[p.i], onClick: () => {}, children: "row " + p.i } as never);
  const data = kinds.map((_, i) => ({ i })), found = signal("");
  let made = 0;
  const App = (): UINode => {
    const text = found.get(), shown = text === "" ? data : data.filter((item) => String(item.i).includes(text));
    return jsx(ScrollView as never, { nativeID: "page", className: "view", children: jsx("div", { className: "ntui-rn-view gap", children: [
      jsx("div", { className: "t1", children: "tools" } as never),
      jsx(FlatList as never, { nativeID: "list", scrollEnabled: false, contentContainerClassName: "gap", data: shown, keyExtractor: (item: { i: number }) => "k" + item.i, estimatedItemSize: 50,
        renderItem: (row: { item: { i: number } }) => { made += 1; return jsx(Row as never, { i: row.item.i } as never); } } as never),
    ] } as never) } as never);
  };
  const tree = new Tree(new StyleBook(loadSheet(parse(CSS), 400, 700), { width: 400, height: 700, rootFontSize: 16, time: 0 }), 400, 700);
  tree.mount(jsx(App as never, {} as never));
  const view = (): Place => tree.places.find((p) => p.element?.className.includes("view") === true)!;
  const seen = (): Map<number, number> => {
    const out = new Map<number, number>();
    for (const p of tree.places) if (p.element?.id.startsWith("r") === true) out.set(Number(p.element.id.slice(1)), yOf(tree, p.node) - view().y / PX);
    return out;
  };
  const check = (): void => {
    const rows = [...seen()].sort((a, b) => a[0] - b[0]);
    expect(rows.length).toBeLessThan(75);
    for (let k = 1; k < rows.length; k++) expect(rows[k]![1] - rows[k - 1]![1]).toBeCloseTo(heightOf(kinds[rows[k - 1]![0]]!) + 6, 2);
    const [first, top] = rows[0]!, [last, y] = rows[rows.length - 1]!;
    if (first > 0) expect(top).toBeLessThanOrEqual(3);
    if (last < total - 1) expect(y + heightOf(kinds[last]!) + 6).toBeGreaterThanOrEqual(600);
  };
  check();
  expect(made).toBeLessThan(75);
  // Below the padding of the page, the tools and the padding of the list.
  expect(seen().get(0)).toBeCloseTo(3 + 11 + 90 + 6 + 11, 2);
  for (let step = 0; step < 300; step++) {
    const by = random(9) === 0 ? random(9000) - 4000 : random(260) - 90, before = seen(), at = view().y;
    const stopped = tree.scrollTo(view(), 0, at + by * PX);
    tree.settle();
    check();
    if (stopped || view().y === 0) continue;
    const after = seen();
    for (const [row, y] of before) if (after.has(row) && y > 3 && y < 600 && after.get(row)! < 600 && after.get(row)! > 3) expect(y - after.get(row)!).toBeCloseTo(by, 1);
  }
  for (let i = 0; i < 40; i++) { tree.scrollTo(view(), 0, 1e9); tree.settle(); }
  expect(seen().has(total - 1)).toBe(true);
  // What was looked for, from the end of the list.
  made = 0;
  found.set("77");
  tree.update();
  for (let i = 0; i < 20; i++) tree.settle();
  const left = [...seen().keys()];
  expect(left.length).toBeGreaterThan(0);
  expect(left.every((i) => String(i).includes("77"))).toBe(true);
  expect(made).toBeLessThan(75);
  tree.update();
  const looked = placesLooked;
  for (let i = 0; i < 50; i++) expect(tree.update()).toBe(false);
  expect(placesLooked - looked).toBe(0);
  tree.unmount();
});

test("a row that comes does not look into those that are there already", () => {
  // What is asked of the props of the rows in each step, with a view that holds few of them and with one that holds many.
  const asks = (height: number, places: string): number => {
    clearTree();
    let asked = 0;
    const Part = (p: { name: string }): UINode => jsx("b", { children: p.name } as never);
    const Row = (p: { item: { i: number } }): UINode => jsx("div", { id: "r" + p.item.i, className: "row", onClick: () => {}, children: jsx(Part as never, { get name(): string { asked += 1; return "row"; } } as never) } as never);
    const data = Array.from({ length: 700 }, (_, i) => ({ i }));
    const tree = new Tree(new StyleBook(loadSheet(parse(CSS + `.row{height:40px}.view{height:${height}px}` + places), 400, height), { width: 400, height, rootFontSize: 16, time: 0 }), 400, height);
    tree.mount(jsx(FlatList as never, { nativeID: "list", className: "view", data, keyExtractor: (item: { i: number }) => "k" + item.i, estimatedItemSize: 40,
      renderItem: (row: { item: { i: number } }) => { const item = row.item; return jsx(Row as never, { get item(): { i: number } { asked += 1; return item; } } as never); } } as never));
    const view = (): Place => tree.places.find((p) => p.element?.className.includes("view") === true)!;
    for (let step = 0; step < 10; step++) { tree.scrollTo(view(), 0, view().y + 40 * PX); tree.settle(); }
    asked = 0;
    for (let step = 0; step < 20; step++) { tree.scrollTo(view(), 0, view().y + 40 * PX); tree.settle(); }
    tree.unmount();
    return asked / 20;
  };
  for (const places of ["", ".row:first-child b{color:red}"]) {
    const few = asks(400, places), many = asks(2400, places);
    expect(few).toBeLessThanOrEqual(12);
    expect(many, `${few} with few rows in view, ${many} with many`).toBeLessThanOrEqual(few + 1);
  }
});

test("rows put in and taken out leave the same page as all of them written again", () => {
  // Every node and every place, as numbers. Where a hidden box would be is not said.
  const all = (tree: Tree): string => {
    const out: string[] = [];
    for (let i = 0; i < mem.readI32(tree.root, N_SPAN); i++) {
      const n = tree.root + i * NODE, number = (n - addressOf(0)) / NODE, hidden = (mem.readI32(styleTable, mem.readI32(n, N_STYLE) * STYLE + S_FLAGS) & F_NONE) !== 0;
      out.push([(mem.readI32(n, N_BITS) & B_ELEMENT) === 0 ? -1 : mem.readI32(nodeKinds, number * 4), ...(hidden ? [N_STYLE, N_UP, N_SPAN] : [N_STYLE, N_UP, N_SPAN, N_X, N_Y, N_W, N_H]).map((at) => mem.readI32(n, at))].join(" "));
    }
    for (const p of tree.places) out.push([p.kind, p.node, p.count, p.outer === undefined ? -1 : tree.places.indexOf(p.outer), p.element?.id ?? "", p.gone, p.kept].join(" "));
    return out.join("\n");
  };
  const rules: [string, boolean][] = [["", true], [".row:nth-child(3n+1){margin-left:5px}.row:first-child b{padding-left:4px}.row:last-child{height:70px}.row:empty{height:9px}", true],
    [".mark + .row{padding-left:3px}", false], [".row:nth-of-type(even){margin-left:5px}", false]];
  for (const [css, passes] of rules) for (const odd of [false, true]) for (const scrolls of [true, false]) {
    clearTree();
    const beat = signal(0), many = signal(500);
    const Row = (p: { i: number }): UINode => {
      const row = jsx("div", { id: "r" + p.i, className: (p.i % 7 === 3 ? "row mark t" : "row t") + p.i % 4, onClick: () => {}, children: p.i % 5 === 0 ? [jsx("b", { children: "row " + p.i } as never), beat as never, jsx("i", { style: { position: "absolute" }, children: "x" } as never)] : p.i % 11 === 0 ? undefined : "row " + p.i } as never);
      return !odd || p.i % 13 !== 6 ? row : p.i % 2 === 0 ? null as unknown as UINode : [row, jsx("p", { children: "two" } as never)] as unknown as UINode;
    };
    const App = (): UINode => {
      const list = jsx(FlatList as never, { nativeID: "list", className: scrolls ? "view" : "", scrollEnabled: scrolls, contentContainerClassName: "gap", data: Array.from({ length: many.get() }, (_, i) => ({ i })), keyExtractor: (item: { i: number }) => "k" + item.i, estimatedItemSize: 50, renderItem: (row: { item: { i: number } }) => jsx(Row as never, { i: row.item.i } as never) } as never);
      const parts = [jsx("div", { className: "t1", onClick: () => {}, children: "before" } as never), list, jsx("div", { className: "t2", onClick: () => {}, children: "after" } as never)];
      return scrolls ? jsx("div", { children: parts } as never) : jsx(ScrollView as never, { nativeID: "page", className: "view", children: parts } as never);
    };
    const tree = new Tree(new StyleBook(loadSheet(parse(CSS + css), 400, 700), { width: 400, height: 700, rootFontSize: 16, time: 0 }), 400, 700);
    tree.mount(jsx(App as never, {} as never));
    const view = (): Place => tree.places.find((p) => p.element?.className.includes("view") === true)!, pass = tree.passRows.bind(tree);
    let passed = 0, whole = 0;
    tree.passRows = (place, rows) => { const done = pass(place, rows); if (done) passed += 1; else whole += 1; return done; };
    for (let step = 0; step < 160; step++) {
      const turn = random(20);
      if (turn === 0) beat.set(step);
      if (turn === 1) many.set(480 + random(40));
      tree.update();
      tree.scrollTo(view(), 0, view().y + (turn === 2 ? random(9000) - 4000 : random(300) - (step % 60 < 40 ? 80 : 220)) * PX);
      tree.settle();
      // Those are gone through one by one. Written once more they count from another row, and do not know the one before the first.
      if (!passes || (odd && css !== "")) continue;
      const now = all(tree), list = tree.places.find((p) => p.rows !== undefined)!;
      tree.replace(list, list.source);
      tree.layoutTouched();
      expect(now === all(tree), css + " " + odd + " " + scrolls + " step " + step).toBe(true);
    }
    if (passes && !(odd && css !== "")) expect(passed).toBeGreaterThan(whole * 4);
    if (!passes) expect(passed).toBe(0);
    tree.unmount();
  }
});
