// Array.prototype.sort as ECMAScript defines it (default string order,
// comparator, stability, undefined last, NaN from the comparator as 0) and
// findLast/findLastIndex. The output is compared with Node.
import { console } from "native:console";
import "native:string";

const words = ["banana", "Apple", "cherry", "apple", "Banana"];
console.log(words.sort().join(","));
const numbers = [10, 9, 1, 100, 25, -3, 0];
console.log(numbers.sort().join(","));
console.log(numbers.sort((a: number, b: number): number => a - b).join(","));
console.log(numbers.sort((a: number, b: number): number => b - a).join(","));

interface Item { name: string; rank: number }
const items: Item[] = [
  { name: "a", rank: 2 }, { name: "b", rank: 1 }, { name: "c", rank: 2 },
  { name: "d", rank: 1 }, { name: "e", rank: 3 }, { name: "f", rank: 2 },
];
console.log(items.sort((x: Item, y: Item): number => x.rank - y.rank).map((item: Item): string => item.name).join(""));

const holes: (number | undefined)[] = [3, undefined, 1, undefined, 2];
console.log(holes.sort().map((value: number | undefined): string => String(value)).join(","));
console.log([3, 1, 2].sort((): number => NaN).join(","));
const same = ["x"];
console.log(same.sort() === same);

const list = [1, 4, 9, 16, 25];
console.log(String(list.findLast((value: number): boolean => value < 10)) + " " + list.findLastIndex((value: number): boolean => value < 10));
console.log(String(list.findLast((value: number): boolean => value > 100)) + " " + list.findLastIndex((value: number): boolean => value > 100));
