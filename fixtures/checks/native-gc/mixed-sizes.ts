// Objects, lists and texts of many sizes, some kept and most not: what was given back is cut and used again, and nothing that is kept changes.
import "native:string";
import { console } from "native:console";
interface Node { left: Node | undefined; right: Node | undefined; value: number }
function tree(depth: number): Node { return depth === 0 ? { left: undefined, right: undefined, value: 1 } : { left: tree(depth - 1), right: tree(depth - 1), value: depth }; }
function sum(node: Node | undefined): number { return node === undefined ? 0 : node.value + sum(node.left) + sum(node.right); }
const kept: Node[] = [], texts: string[] = Array.from({ length: 500 }, () => "");
let total = 0;
for (let round = 0; round < 40; round++) {
  kept[round % 5] = tree(12);
  for (let i = 0; i < 20000; i++) { const list = [i, i + 1, i + 2].slice(0, i % 4); total += list.length; if (i % 97 === 0) texts[i % 500] = "x".repeat(i % 700) + String(i); }
  total += sum(kept[round % 5]);
}
let size = 0; for (const text of texts) size += text.length;
console.log(total, size, kept.map((one) => sum(one)).join(","));
