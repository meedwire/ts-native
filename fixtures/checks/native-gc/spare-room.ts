// What has room to spare, in memory that was used before: an address that was there once does not keep alive what nobody uses.
import { console } from "native:console";
import { foreign, type usize } from "native:ffi";
import "native:string";

const gc = foreign.lib("c"), live = gc.fn<() => usize>("ntsc_gc_live_bytes"), collect = gc.fn<() => usize>("ntsc_gc_collect");
const MANY = 4000, BIG = 20000, SLOTS = 8;
let big: number[][] = [], pins: number[][] = [];

// Memory full of the addresses of BIG, of lists that nobody keeps; one in ten stays, so that the rest does not go back to the system.
function used(): void {
  big = Array.from({ length: SLOTS }, () => Array.from({ length: BIG }, (_, index) => index));
  const lists: number[][][] = [];
  for (let i = 0; i < MANY; i++) { const list: number[][] = []; for (let j = 0; j < SLOTS; j++) { const one = big[(i + j) % SLOTS]; if (one !== undefined) list.push(one); } lists.push(list); pins.push([i]); }
}
function check<T>(name: string, make: (index: number) => T): void {
  used();
  collect();
  const kept: T[] = [];
  for (let i = 0; i < MANY; i++) kept.push(make(i));
  collect();
  const before = live();
  big = [];
  collect();
  // A frame may keep an address of its own: one or two of them, and never all at O2 (at O0 it keeps the list of them).
  console.log(name, before - live() >= BIG * 8 * (SLOTS - 2) ? "ok" : "holds what nobody uses", kept.length);
  pins = [];
}
function rest(...all: number[]): number[] { return all; }

check("push", (i) => { const list: number[] = []; list.push(i); return list; });
check("what splice takes out", (i) => [i, i + 1, i + 2].splice(1, 1));
check("splice that puts more in", (i) => { const list = [i, i + 1, i + 2]; list.splice(1, 0, i); return list; });
check("a longer length", (i) => { const list = [i, i + 1, i + 2]; list.length = 4; return list; });
check("rest", (i) => rest(i));
check("text that grows", (i) => { let text = "a"; for (let j = 0; j < 9; j++) text += String(i); return text; });
check("a long text that grows", (i) => { let text = "a"; for (let j = 0; j < 40; j++) text += String(i); return text; });
check("keys", (i) => Object.keys({ one: i }));
check("map", (i) => [i].map((one) => one + 1));
check("spread", (i) => [...[i], i]);
