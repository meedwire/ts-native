// What each operation of the store costs: the best of seven, in nanoseconds.
import { console } from "native:console";
import { performance } from "native:performance";
import process from "native:process";
import { createStore } from "@meedwire/native-store";
import { subscribeWithSelector } from "@meedwire/native-store/middleware";
import { shallow } from "@meedwire/native-store/shallow";

interface S { n: number; name: string; list: number[]; ok: boolean }
const bench = (what: string, turns: number, run: () => void): void => {
  let best = 1e9;
  for (let round = 0; round < 7; round++) {
    const at = performance.now();
    for (let i = 0; i < turns; i++) run();
    best = Math.min(best, (performance.now() - at) * 1e6 / turns);
  }
  console.log(`${what}: ${best.toFixed(0)} ns`);
};
const make = () => createStore<S>()(() => ({ n: 0, name: "a", list: [1], ok: true }));
let count = 0, turn = 0;

const none = make();
bench("setState({ n })", 200000, () => none.setState({ n: ++turn }));
bench("setState((s) => ({ n }))", 200000, () => none.setState((s) => ({ n: s.n + 1 })));
bench("setState(whole, true)", 200000, () => none.setState({ n: ++turn, name: "a", list: none.getState().list, ok: true }, true));

const many = make();
for (let i = 0; i < 1000; i++) many.subscribe((s) => { count += s.n & 1; });
bench("setState({ n }), 1000 listeners", 3000, () => many.setState({ n: ++turn }));
bench("setState of the same state, 1000 listeners", 200000, () => many.setState((s) => s));
bench("subscribe and unsubscribe, 1000 listeners", 20000, () => many.subscribe(() => { count++; })());

const chosen = createStore<S>()(subscribeWithSelector((): S => ({ n: 0, name: "a", list: [1], ok: true })));
for (let i = 0; i < 1000; i++) chosen.subscribe((s) => s.name, () => { count++; });
bench("setState({ n }), 1000 selectors that do not change", 3000, () => chosen.setState({ n: ++turn }));

const a = { a: 1, b: 2, c: 3, d: "x" }, b = { a: 1, b: 2, c: 3, d: "x" };
bench("shallow, 4 fields", 200000, () => { if (shallow(a, b)) count++; });
const left = Array.from({ length: 100 }, (_, i) => i), right = left.slice();
bench("shallow, list of 100", 20000, () => { if (shallow(left, right)) count++; });

for (let i = 0; i < 300000; i++) many.setState({ n: i });
console.log(`memory after 300 thousand setState with 1000 listeners: ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
if (count === 0) console.log("nobody was told");
