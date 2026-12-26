// native:gc — allocation churn through the self-hosted allocator paths.
// Exercises heap-object, array-grow and string allocations in bulk (the exact
// lanes the TS GC kernel serves on shared builds) and proves the program stays
// correct across the churn: sums survive, dead garbage is simply abandoned.
import { console } from "native:console";
import "native:string";

type Box = { value: number; label: string };

function makeBox(value: number): Box {
  return { value, label: "box-" + value };
}

let liveSum = 0;
const keep: Box[] = [];

let i = 0;
while (i < 20000) {
  const box = makeBox(i);
  // Garbage: a short-lived array + string per iteration, dropped immediately.
  const scratch: number[] = [];
  scratch.push(i);
  scratch.push(i * 2);
  const tag = box.label + ":" + scratch.length;
  if (tag.length < 0) console.log("unreachable");
  // Keep 1 in 1000 alive to prove survivors stay intact through the churn.
  if (i % 1000 === 0) keep.push(box);
  i += 1;
}

let j = 0;
while (j < keep.length) {
  // NOTE: no non-null assertion here — `keep[j]!.value` miscompiles (SIGSEGV)
  // as of 2026-07-11; plain index access compiles correctly.
  liveSum += keep[j].value;
  j += 1;
}

// 0+1000+...+19000 = 190000; 20 survivors.
console.log("GC_ALLOC_CHURN_DONE survivors=" + keep.length + " sum=" + liveSum);
