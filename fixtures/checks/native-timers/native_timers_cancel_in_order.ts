// Cancelling a timer costs the same whatever the others are: the oldest first, as a cache that is cleared does, or the newest first.
import { console } from "native:console";
import { Date } from "native:date";
import { clearTimeout, setTimeout, type NativeTimeout } from "native:timers";

const COUNT = 20000;
let ran = 0;
function made(): NativeTimeout[] {
  const held: NativeTimeout[] = [];
  for (let i = 0; i < COUNT; i += 1) held.push(setTimeout(() => { ran += 1; }, 60000));
  return held;
}
function cancel(held: NativeTimeout[]): number {
  const from = Date.now();
  for (const timer of held) clearTimeout(timer);
  return Date.now() - from;
}
cancel(made());
const newest = cancel(made().reverse()), oldest = cancel(made());
// Before, 20,000 of them were 200 million steps from the oldest and none from the newest: 8 s against 3 ms.
console.log("the oldest first " + (oldest < newest * 10 + 100 ? "costs the same" : "costs " + oldest + " ms against " + newest));

// Every one is still found, whatever left before it.
const kept = made();
for (let i = 0; i < COUNT; i += 3) clearTimeout(kept[i]!);
for (let i = 1; i < COUNT; i += 3) clearTimeout(kept[i]!);
for (let i = 2; i < COUNT; i += 3) kept[i]!.refresh();
for (let i = COUNT - 1; i >= 0; i -= 1) clearTimeout(kept[i]!);
setTimeout(() => console.log("ran " + ran), 1);
