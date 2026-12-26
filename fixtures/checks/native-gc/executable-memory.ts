import { console } from "native:console";
import { foreign, type usize } from "native:ffi";
import "native:string";

// A command-line program returns the memory of what it no longer uses, and keeps what it still does.
const live = foreign.lib("c").fn<() => usize>("ntsc_gc_live_bytes");
interface Item { id: number; name: string; tags: string[]; next: Item | null }

let kept: Item[] = [];
let highest = 0;
let total = 0;
for (let round = 0; round < 60; round++) {
  const all: Item[] = [];
  for (let i = 0; i < 10000; i++) all.push({ id: i, name: "item " + i, tags: ["a" + i, "b"], next: i > 0 ? all[i - 1]! : null });
  for (const one of all) total += one.name.length + one.tags.length + (one.next?.id ?? 0);
  if (round % 20 === 0) kept = all.slice(0, 1000);
  highest = Math.max(highest, live());
}
console.log(total);
console.log(kept.length, kept[999]!.name, kept[999]!.tags.join("+"), kept[999]!.next!.next!.id);
// Each round leaves some 8 MB behind: all of them together would be near 500 MB.
console.log(highest < 80_000_000 ? "bounded" : "grows: " + highest);

// A list that grows, by push and by index, and a literal that does.
const grown = ["x"];
for (let i = 0; i < 9; i++) grown.push("p" + i);
grown[14] = "end";
console.log(grown.length, grown[9], grown[12] === undefined, grown[14]);
