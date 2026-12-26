// `object[key] = value` reads the object, then the key, then runs the value, whatever the value changes; and a default
// that makes a function reads the parameters of its own call.
import { console } from "native:console";
import "native:string";
const log: string[] = [];
function say<T>(name: string, value: T): T { log.push(name); return value; }
function flush(what: string): void { console.log(what, log.join()); log.length = 0; }
let list = [1, 2, 3], at = 0;
const first = list;
function moved(value: number): number { list = [7, 7, 7]; at = 2; return value; }
say("list", list)[say("key", 1)] = say("value", 9);
flush(list.join());
list[at] = moved(5);
console.log(first.join(), list.join(), at);
class Box {
  next = 0;
  items: number[] = [0, 0, 0];
  fresh(): number { this.items = [4, 4, 4]; return this.next++; }
  fill(): string { const before = this.items; this.items[this.next] = this.fresh() + 10; return `${before.join()} ${this.items.join()} ${this.next}`; }
}
const box = new Box();
console.log(box.fill(), "|", box.fill());
function local(): string {
  const out = [0, 0, 0, 0];
  let i = 0;
  out[i++] = i;
  out[i] = (i = 3) * 2;
  out[i] = i--;
  const bump = (): number => { i++; return 8; };
  out[i - 1] = bump();
  return `${out.join()} ${i}`;
}
console.log(local());
const bytes = new Uint8Array(3);
say("bytes", bytes)[say("key", 1)] = say("value", 9);
flush(`${bytes[0]} ${bytes[1]} ${bytes[2]}`);
const point: { x: number; y?: number } = { x: 1 };
say("point", point).y = say("value", 6);
flush(`${point.x} ${point.y}`);
say("list", list)[say("key", 0)] += say("value", 1);
flush(list.join());

const name = "outside";
function early(name: string, read = () => name): string { const inside = () => name + "!"; return read() + inside(); }
console.log(early("given"), early("given", () => name));
function two(base: number, add = (n: number) => n + base, twice = (n: number) => add(add(n))): number { base++; return twice(1) + base; }
console.log(two(10), two(1, (n) => n * 2));
const arrow = (list: number[] = [1, 2], count = () => list.length): number => { list.push(3); return count(); };
console.log(arrow(), arrow([]), arrow(undefined, () => 40));
class Late {
  constructor(readonly size: number, readonly area = () => size * this.size) {}
  scaled(by: number, make = () => this.size * by): number { return make() + this.area(); }
}
console.log(new Late(3).scaled(5), new Late(2, () => 1).scaled(1, () => 7));
function shadow(value = 1, read = () => value): string { { const value = "block"; return value + read(); } }
console.log(shadow(), shadow(4));
