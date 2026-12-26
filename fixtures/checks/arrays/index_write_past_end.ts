// `a[i] = v` with i at or past a.length grows the array to i + 1, as in
// JavaScript; the holes read undefined. It was a silent no-op: an array
// created empty and filled by index stayed empty. Covered: the first write of
// an empty array, a hole, writes far past the end (several capacity
// doublings), after push, objects and their methods, through a parameter and
// inside a closure, and the length afterwards. Compared with Node.
import { console } from "native:console";
import "native:string";

class Item {
  value: number;
  constructor(value: number) { this.value = value; }
  twice(): number { return this.value * 2; }
}

function describe(list: (number | undefined)[]): string {
  let out = "len=" + list.length + " [";
  let index = 0;
  while (index < list.length) {
    out += (index > 0 ? "," : "") + list[index];
    index += 1;
  }
  return out + "]";
}

const empty: number[] = [];
empty[0] = 10;
console.log("first write " + describe(empty));

const holes: (number | undefined)[] = [];
holes[3] = 4;
console.log("hole " + describe(holes) + " hole value=" + holes[1]);

const far: number[] = [1];
far[100] = 101;
console.log("far len=" + far.length + " [0]=" + far[0] + " [50]=" + far[50] + " [100]=" + far[100]);

const pushed: number[] = [];
pushed.push(1, 2);
pushed[5] = 6;
pushed.push(7);
console.log("after push " + describe(pushed));

const items: Item[] = [];
items[0] = new Item(3);
items[1] = new Item(4);
console.log("objects len=" + items.length + " twice=" + items[0].twice() + "," + items[1].twice());

function setAt(list: Item[], index: number, value: Item): void {
  list[index] = value;
}
const viaParam: Item[] = [];
setAt(viaParam, 2, new Item(9));
console.log("parameter len=" + viaParam.length + " [2]=" + viaParam[2].value + " [0]=" + viaParam[0]);

const inClosure: string[] = [];
const fill = (count: number): void => {
  let index = 0;
  while (index < count) {
    inClosure[index] = "s" + index;
    index += 1;
  }
};
fill(40);
console.log("closure len=" + inClosure.length + " first=" + inClosure[0] + " last=" + inClosure[39]);

const sequential: number[] = [];
let index = 0;
while (index < 1000) {
  sequential[index] = index * index;
  index += 1;
}
let sum = 0;
index = 0;
while (index < sequential.length) {
  sum += sequential[index]!;
  index += 1;
}
console.log("sequential len=" + sequential.length + " sum=" + sum);
