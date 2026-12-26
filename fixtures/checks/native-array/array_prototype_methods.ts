import { console } from "native:console";

// Array.prototype methods with ECMAScript semantics, checked line by line
// against Node: callbacks get (value, index, array) and `thisArg`, relative
// indices count from the end, `includes` finds NaN, `reduce` without an
// initial value starts from the first element.

const numbers: number[] = [3, 1, 4, 1, 5, 9, 2, 6];
const words: string[] = ["alpha", "beta", "gamma"];

console.log("join " + numbers.join() + " | " + words.join("-") + " | " + [1, [2, 3], null, undefined, "x"].join(";"));
console.log("map " + numbers.map((n: number, i: number): number => n * 10 + i).join(","));
console.log("filter " + numbers.filter((n: number): boolean => n % 2 === 1).join(","));
let visited = "";
words.forEach((word: string, index: number, array: string[]): void => {
  visited += index + ":" + word + "/" + array.length + " ";
});
console.log("forEach " + visited);
console.log("some " + numbers.some((n: number): boolean => n > 8) + " " + numbers.some((n: number): boolean => n > 9));
console.log("every " + numbers.every((n: number): boolean => n > 0) + " " + numbers.every((n: number): boolean => n > 1));
console.log("find " + numbers.find((n: number): boolean => n > 4) + " " + numbers.find((n: number): boolean => n > 40));
console.log("findIndex " + numbers.findIndex((n: number): boolean => n === 5) + " " + numbers.findIndex((n: number): boolean => n === 50));
console.log("reduce " + numbers.reduce((sum: number, n: number): number => sum + n, 0) + " " + numbers.reduce((a: number, b: number): number => (a > b ? a : b)));
console.log("indexOf " + numbers.indexOf(1) + " " + numbers.indexOf(1, 2) + " " + numbers.indexOf(7) + " " + words.indexOf("gamma") + " " + numbers.indexOf(6, -1));
console.log("lastIndexOf " + numbers.lastIndexOf(1) + " " + numbers.lastIndexOf(1, 2));
console.log("includes " + numbers.includes(9) + " " + numbers.includes(10) + " " + [NaN].includes(NaN) + " " + words.includes("beta"));
console.log("slice " + numbers.slice(2).join(",") + " | " + numbers.slice(1, 3).join(",") + " | " + numbers.slice(-2).join(",") + " | " + numbers.slice().length);
console.log("concat " + words.concat(["delta"], "epsilon").join(","));
const reversed = [1, 2, 3, 4];
reversed.reverse();
console.log("reverse " + reversed.join(","));
const filled: number[] = [0, 0, 0, 0, 0];
filled.fill(7, 1, -1);
console.log("fill " + filled.join(","));
const queue: string[] = ["a", "b", "c"];
const first = queue.shift();
const length = queue.unshift("x", "y");
console.log("shift/unshift " + first + " " + length + " " + queue.join(","));
console.log("at " + numbers.at(0) + " " + numbers.at(-1) + " " + numbers.at(100));
const pushed: number[] = [1];
const more: number[] = [2, 3, 4];
console.log("push spread " + pushed.push(...more) + " " + pushed.join(","));
const copy = [...numbers, 0];
console.log("array spread " + copy.length + " " + copy.join(""));
console.log("isArray " + Array.isArray(numbers) + " " + Array.isArray("numbers"));
interface Scale {
  factor: number;
}
const scale: Scale = { factor: 3 };
console.log("thisArg " + [1, 2].map(function (this: Scale, n: number): number {
  return n * this.factor;
}, scale).join(","));
console.log("ARRAY_METHODS_DONE");
