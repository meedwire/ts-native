// native:util against Node: inspect's layout (quotes, keys, nesting depth 2,
// 80-column break, arrays of more than six entries in columns, circular refs),
// format's directives, debuglog without NODE_DEBUG and promisify. Compared with Node.
import { console } from "native:console";
import util, { debuglog, format, inspect, promisify } from "native:util";

console.log(inspect("plain"), inspect("it's"), inspect("say \"it's\""), inspect("tab\there\nnew"));
console.log(inspect(42), inspect(-0), inspect(1.5), inspect(true), inspect(null), inspect(undefined));
console.log(inspect([]), inspect({}), inspect([1, 2, 3]), inspect({ a: 1, b: "x" }));
console.log(inspect({ "b-c": 1, _ok: 2, $no: 3, "1x": 4, "": 5 }));
console.log(inspect({ a: { b: { c: { d: 1 } } } }));
console.log(inspect({ a: { b: { c: {} } } }));
console.log(inspect({ a: [1, [2, [3, [4]]]] }));
console.log(inspect([1, 2, 3, 4, 5, 6, 7]));
console.log(inspect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26]));
console.log(inspect(["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"]));
console.log(inspect({ name: "a fairly long string value here", other: "another fairly long string", third: 3 }));
console.log(inspect({ list: [1, 2, 3], nested: { deep: { deeper: true } }, flag: false }));
console.log(inspect({ a: 1 }, { depth: 0 }), inspect({ a: { b: 1 } }, { depth: 0 }));
const big: number[] = [];
for (let i = 0; i < 105; i++) big.push(i % 10);
console.log(inspect(big));
interface Node { name: string; self?: Node }
const loop: Node = { name: "loop" };
loop.self = loop;
console.log(inspect(loop));
console.log(inspect([() => 1]));

console.log(format("%s is %d years and %i days, %f", "ana", 42, 12.7, 1.25));
console.log(format("%j and %o and %O", { a: [1] }, [1, 2], { b: 2 }));
console.log(format("100%% sure, %s", "yes"), format("%s", -0), format("%d", "12"), format("%s %s", "only"));
console.log(format("no directives", 1, "two", { three: 3 }), format(1, "a", [2]));
console.log(format("%c styled", "color: red"), format("%x unknown", 5));
console.log(util.format("%s", { nested: { deep: 1 } }), util.inspect("via default"));

const debug = debuglog("util-fixture");
debug("not printed without NODE_DEBUG %d", 1);

function later(value: number, callback: (error: Error | null, result?: number) => void): void {
  setTimeout((): void => {
    if (value < 0) callback(new Error("negative"));
    else callback(null, value * 2);
  }, 1);
}
import { setTimeout } from "native:timers";
const laterAsync = promisify<number>(later);
laterAsync(21).then((result: number): Promise<void> => {
  console.log("promisify", result);
  return laterAsync(-1).then((): void => { console.log("unexpected"); });
}).catch((error: unknown): void => {
  console.log("promisify rejected", error instanceof Error ? error.message : "?");
});
