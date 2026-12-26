import { console } from "native:console";

// Array.prototype.push com vários argumentos: todos entram, em ordem, e o retorno
// é o novo comprimento. Antes só o primeiro argumento era empurrado.
const a: number[] = [];
const n1 = a.push(1, 2, 3);
console.log("push3 " + n1 + " " + a.length + " " + a.join(","));
const n2 = a.push(4);
console.log("push1 " + n2 + " " + a.join(","));
const n3 = a.push(5, 6);
console.log("push2 " + n3 + " " + a.join(","));

class Bag {
  items: number[] = [];
  add(): number {
    return this.items.push(7, 8, 9, 10);
  }
}
const bag = new Bag();
console.log("member " + bag.add() + " " + bag.items.join(","));

const words: string[] = [];
words.push("a", "b", "c");
console.log("strings " + words.length + " " + words.join("-"));

let order = "";
function tap(x: number): number {
  order += x;
  return x * 2;
}
const o: number[] = [];
o.push(tap(1), tap(2), tap(3));
console.log("order " + order + " " + o.join(","));

const grown: number[] = [];
for (let i = 0; i < 10; i++) grown.push(i, i * 10);
console.log("grow " + grown.length + " " + grown[18] + " " + grown[19]);

type Point = { x: number; y: number };
const points: Point[] = [];
points.push({ x: 1, y: 2 }, { x: 3, y: 4 });
console.log("objects " + points.length + " " + points[0]!.x + " " + points[1]!.y);

const fromArgs: number[] = [100];
const extra = fromArgs.length + 1;
fromArgs.push(extra, extra + 1);
console.log("expr " + fromArgs.join(","));
console.log("NATIVE_ARRAY_PUSH_MANY_DONE");
