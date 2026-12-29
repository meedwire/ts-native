// One operation, as many times as asked, for `/usr/bin/time -l`: `operation <name> <turns>`. Two runs with different turns, subtracted and divided by
// the difference, give the instructions of one operation, which do not depend on how busy the machine is. The names are the modes below.
import { console } from "native:console";
import process from "native:process";
import { createStore } from "@meedwire/native-store";
import { shallow } from "@meedwire/native-store/shallow";
interface S { n: number; name: string; list: number[]; ok: boolean }
const store = createStore<S>()(() => ({ n: 0, name: "a", list: [1], ok: true }));
const many = createStore<S>()(() => ({ n: 0, name: "a", list: [1], ok: true }));
let turn = 0, count = 0;
for (let i = 0; i < 1000; i++) many.subscribe((s) => { count += s.n & 1; });
function join<T extends object>(a: T, b: Partial<T>): T { return { ...a, ...b }; }
const start: S = { n: 0, name: "a", list: [1], ok: true };
const left = { a: 1, b: 2, c: 3, d: "x" }, right = { a: 1, b: 2, c: 3, d: "x" };
let kept: S = start;
const mode = process.argv[2] ?? "", turns = Number(process.argv[3] ?? "0");
function go(run: () => void): void { for (let i = 0; i < turns; i++) run(); }
if (mode === "set") go(() => store.setState({ n: ++turn }));
if (mode === "whole") go(() => store.setState({ n: ++turn, name: "a", list: start.list, ok: true }, true));
if (mode === "tell") go(() => many.setState({ n: ++turn }));
if (mode === "generic") go(() => { kept = join(start, { n: ++turn }); });
if (mode === "typed") go(() => { const part: Partial<S> = { n: ++turn }; kept = { ...start, ...part }; });
if (mode === "literal") go(() => { kept = { n: ++turn, name: "a", list: start.list, ok: true }; });
if (mode === "shallow") go(() => { if (shallow(left, right)) count++; });
if (mode === "none") go(() => { turn++; });
console.log(String(kept.n + count + turn > 0));
