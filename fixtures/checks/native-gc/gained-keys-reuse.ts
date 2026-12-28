import { console } from "native:console";
import { foreign, type usize } from "native:ffi";
import "native:string";
const collect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");
interface Placed { name: string; place: number }
function nameOf(from: Placed): string { return from.name; }
function placeOf(from: Placed): number { return from.place; }
function place(on: Placed, at: number): void { on.place = at; }
function nameFirst(at: number): Placed { return Object.assign({ name: "a" + at, place: at }, { gained: "g" + at }); }
function nameLast(at: number): Placed { return Object.assign({ other: at, place: at, name: "a" + at }, { gained: "g" + at }); }
function wrongIn(made: (at: number) => Placed, count: number, kept: Placed[] | null): number {
  let wrong = 0;
  for (let at = 0; at < count; at++) {
    const one = made(at);
    for (let again = 0; again < 3; again++) {
      if (nameOf(one) !== "a" + at || placeOf(one) !== at + again) wrong += 1;
      place(one, at + again + 1);
    }
    if (kept !== null) kept.push(one);
  }
  return wrong;
}
for (let at = 0; at < 500; at++) nameFirst(at);
// All of the first ones die before the second ones come, and these take the memory that they leave.
const first = wrongIn(nameFirst, 2000, null);
collect();
const kept: Placed[] = [];
console.log("wrong", first, wrongIn(nameLast, 20_000, kept), kept.length);
