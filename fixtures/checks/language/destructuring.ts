import { console } from "native:console";

// Destructuring with JavaScript's results: object and array patterns in
// declarations, parameters, loops and assignments, with renames, defaults,
// nesting, holes and rest elements. Checked line by line against Node.

interface Options {
  host: string;
  port?: number;
  path?: string;
  nested: { depth: number; label: string };
}

const options: Options = { host: "localhost", nested: { depth: 2, label: "n" } };
const { host, port = 80, path: route = "/" } = options;
console.log("object " + host + " " + port + " " + route);

const { nested: { depth, label: tag } } = options;
console.log("nested " + depth + " " + tag);

const numbers: number[] = [10, 20, 30, 40];
const [first, second] = numbers;
const [, , third] = numbers;
const [head, ...tail] = numbers;
console.log("array " + first + " " + second + " " + third + " " + head + " " + tail.join(","));

const short: number[] = [1];
const [one, two = 2, three = 3] = short;
console.log("array defaults " + one + " " + two + " " + three);

const pairs: [string, number][] = [["a", 1], ["b", 2]];
let fromLoop = "";
for (const [key, value] of pairs) fromLoop += key + value + ";";
console.log("for of " + fromLoop);

interface Point {
  x: number;
  y: number;
}
const points: Point[] = [{ x: 1, y: 2 }, { x: 3, y: 4 }];
let sum = 0;
for (const { x, y } of points) sum += x * y;
console.log("for of object " + sum);

function describe({ host, port = 443 }: { host: string; port?: number }): string {
  return host + ":" + port;
}
console.log("parameter " + describe({ host: "h" }) + " " + describe({ host: "h", port: 8 }));

const swap = ([a, b]: [number, number]): string => b + "," + a;
console.log("arrow parameter " + swap([1, 2]));

function withDefault({ size = 5 }: { size?: number } = {}): number {
  return size;
}
console.log("parameter default " + withDefault() + " " + withDefault({ size: 7 }));

let left = 1;
let right = 2;
[left, right] = [right, left];
console.log("swap " + left + " " + right);

let assignedHost = "";
let assignedPort = 0;
({ host: assignedHost, port: assignedPort = 1 } = options);
console.log("assignment " + assignedHost + " " + assignedPort);

const makers: (() => string)[] = [];
for (const [key] of pairs) makers.push((): string => key);
let made = "";
for (const make of makers) made += make();
console.log("captured " + made);

const { x: px, ...others } = { x: 1, y: 2, z: 3 };
console.log("object rest " + px + " " + others.y + " " + others.z);

// A number as the key: of a list, a tuple, a match and an object; and a getter in a nested pattern of an assignment.
function numbered(list: string[], tuple: [string, number], byNumber: { 0: string; 1: string }): string {
  const { 0: head, length, 9: absent = "none" } = list, { 1: count } = tuple, { 1: named } = byNumber;
  let later = "", again = "";
  ({ 1: later } = list);
  ({ 0: again } = byNumber);
  return [head, length, absent, count + 1, named, later, again].join(" ");
}
console.log("numbers " + numbered(["a", "b"], ["t", 7], { 0: "p", 1: "q" }));
const found = /b(c)/.exec("abc");
if (found !== null) {
  const { 0: all, 1: one } = found;
  console.log("match " + all + " " + one);
}
class Box { #size = 3; get twice(): number { return this.#size * 2; } }
let twice = 0;
({ box: { twice } } = { box: new Box() });
console.log("nested getter " + twice);
console.log("DESTRUCTURING_DONE");
