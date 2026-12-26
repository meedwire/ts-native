import { console } from "native:console";

// `x ?? fallback` whose left side is not a compile-time constant: the constant
// folder answered `fallback` for every such `x`, so `(o.n ?? 0) + 1` ignored the
// value written to `o.n`. Checked against Node in O0 and O2.

interface Stats {
  calls?: number;
}
const stats: Stats = { calls: 0 };
stats.calls = 1;
stats.calls = (stats.calls ?? 0) + 1;
console.log("member " + stats.calls);

function pick(value: number | undefined): number {
  return value ?? -1;
}
console.log("parameter " + pick(5) + " " + pick(undefined));

let maybe: string | undefined = "set";
console.log("local " + (maybe ?? "fallback"));
maybe = undefined;
console.log("local undefined " + (maybe ?? "fallback"));
console.log("NULLISH_COALESCING_UNKNOWN_LEFT_DONE");
