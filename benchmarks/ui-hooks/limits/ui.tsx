// What each thing costs apart from the drawing: a hook with nothing new, one change in a list of 1,000 rows, a component mounted.
import { console } from "native:console";
import { performance } from "native:performance";
import { foreign, type usize } from "native:ffi";
import process from "native:process";
import "native:string";
import { useCallback, useEffect, useMemo, useRef, useState, type FC } from "react";
import { signal } from "@meedwire/ts-native-ui";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";
import type { UINode } from "@meedwire/ts-native-ui";

const sheet = parse(".row { height: 20px; }"), HOOKS = 200, ROWS = 1000, MANY = 20000;
function show(page: UINode): ScenePage { const shown = new ScenePage(page, sheet, 400, 800, 1, {}); shown.frames(); return shown; }

const again: (() => void)[] = [], same = [1, "a"] as const, twice = () => 2;
function None() { const [, set] = useState(0); again[0] = () => set((n) => n + 1); return <p />; }
function Refs() { const [, set] = useState(0); for (let i = 0; i < HOOKS; i++) useRef(0); again[0] = () => set((n) => n + 1); return <p />; }
function Memos() { const [, set] = useState(0); for (let i = 0; i < HOOKS; i++) useMemo(twice, [same[0], same[1]]); again[0] = () => set((n) => n + 1); return <p />; }
function Callbacks() { const [, set] = useState(0); for (let i = 0; i < HOOKS; i++) useCallback(() => i, [same[0], same[1]]); again[0] = () => set((n) => n + 1); return <p />; }
// What the two above make before they call the hook: a list, and a list and a function.
function Lists() { const [, set] = useState(0); for (let i = 0; i < HOOKS; i++) { const list = [same[0], same[1]]; if (list.length === 3) again.pop(); } again[0] = () => set((n) => n + 1); return <p />; }
function Makes() { const [, set] = useState(0); for (let i = 0; i < HOOKS; i++) { const list = [same[0], same[1]], make = () => i; if (list.length === 3) again.push(() => { make(); }); } again[0] = () => set((n) => n + 1); return <p />; }
function runs(One: FC<{}>, times: number): number {
  const shown = show(<One />), tree = shown.screen.tree, start = performance.now();
  for (let i = 0; i < times; i++) { again[0]?.(); tree.update(); }
  const took = (performance.now() - start) * 1e6 / times;
  shown.close();
  return took;
}

const sets: (() => void)[] = [];
function Row({ index }: { index: number }) {
  const [count, setCount] = useState(0);
  sets[index] = () => setCount((n) => n + 1);
  return <div className="row">{`${index} ${count}`}</div>;
}
function rows(): void {
  const list = show(<div>{Array.from({ length: ROWS }, (_, index) => <Row key={index} index={index} />)}</div>);
  let updating = 0, drawing = 0;
  for (let i = 0; i < 4000; i++) {
    const start = performance.now();
    sets[(i * 7) % ROWS]?.();
    list.screen.tree.update();
    const updated = performance.now();
    list.frames();
    updating += updated - start;
    drawing += performance.now() - updated;
  }
  console.log(`one of ${ROWS} rows: ${(updating / 4).toFixed(2)} us, and ${(drawing / 4).toFixed(2)} us to draw`);
  const still = performance.now();
  for (let i = 0; i < 100000; i++) list.screen.tree.update();
  console.log(`a frame with nothing new: ${((performance.now() - still) * 10).toFixed(1)} ns`);
  list.close();
}

const shared = signal(0);
function Plain() { shared.get(); return <p />; }
function State() { useState(0); return <p />; }
function Ref() { useRef(0); return <p />; }
function Effect() { useEffect(() => {}, []); return <p />; }
function Five() { const [n] = useState(0); useRef(0); useMemo(twice, [n]); useCallback(twice, [n]); useEffect(() => {}, [n]); return <p />; }
// What is alive in the heap.
const gc = foreign.lib("c"), liveBytes = gc.fn<() => usize>("ntsc_gc_live_bytes"), collect = gc.fn<() => usize>("ntsc_gc_collect"), lastMarked = gc.fn<() => usize>("ntsc_gc_last_marked_allocations");
function live(): number { collect(); return Number(liveBytes()); }
function many(One: FC<{}>): ScenePage { return show(<div>{Array.from({ length: MANY }, (_, index) => <One key={index} />)}</div>); }
function visit(One: FC<{}>): void { many(One).close(); }
function weigh(name: string, One: FC<{}>): void {
  // The first page also makes what stays for the others: the tables of the engine and the lists of the place.
  visit(One);
  const before = live(), page = many(One), mounted = live() - before;
  page.close();
  console.log(`${name}: ${(mounted / MANY).toFixed(0)} bytes each`);
}
// Pages that come and go: what does not leave with them adds up.
function leaves(One: FC<{}>): void {
  const left: string[] = [];
  for (let i = 0; i < 24; i++) { visit(One); left.push(`${(live() / 1024).toFixed(0)}/${Number(lastMarked())}`); }
  console.log(`KB and objects alive after each page that left: ${left.join(" ")}`);
}
function pieces(): void {
  const none = runs(None, 2000);
  console.log(`a run of one component: ${none.toFixed(0)} ns`);
  for (const [name, One, Without] of [["useRef", Refs, None], ["useMemo", Memos, Lists], ["useCallback", Callbacks, Makes]] as const) {
    const all = runs(One, 2000), app = runs(Without, 2000);
    console.log(`${name} with nothing new: ${((all - app) / HOOKS).toFixed(1)} ns, and ${((app - none) / HOOKS).toFixed(1)} ns of what the component makes for it`);
  }
  rows();
  for (const [name, One] of [["with a signal", Plain], ["with useState", State], ["with useRef", Ref], ["with useEffect", Effect], ["with five hooks", Five]] as const) weigh(name, One);
}
// One piece only, as many times as asked, to compare instructions and cycles: `/usr/bin/time -l limits useMemo 20000`, less the same of `list`.
const alone = [["none", None], ["useRef", Refs], ["useMemo", Memos], ["useCallback", Callbacks], ["list", Lists], ["makes", Makes]] as const;
const asked = alone.find(([name]) => name === process.argv[2]);
if (process.argv[2] === "leaves") leaves(process.argv[3] === "signal" ? Plain : Five); else if (asked === undefined) pieces(); else runs(asked[1], Number(process.argv[3] ?? "20000"));
