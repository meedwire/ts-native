// `{ a, ...rest }` has what the object has, not what its type declares: a field the type does not mention goes with the rest, an
// optional field that is absent stays absent (it was a key with `undefined`, which won over a default in `{ ...defaults, ...rest }`),
// and what the pattern took stays out. In a declaration, a parameter, an assignment and a nested pattern. Compared with Node.
import { console } from "native:console";
import "native:string";

function text(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? value.toString() : typeof value === "boolean" ? (value ? "yes" : "no")
    : value === undefined ? "undefined" : Array.isArray(value) ? value.length.toString() + " items" : typeof value;
}

/** The fields in alphabetical order: an object keeps those of its type first. */
function show(value: object): string {
  return Object.entries(value).map((entry: [string, unknown]): string => entry[0] + "=" + text(entry[1])).sort().join("&");
}

interface Named { name: string; size?: number; color?: string }
interface Wide extends Named { extra: number; more: string[] }

const wide: Wide = { name: "w", extra: 7, more: ["x", "y"], color: "red" };
const seen: Named = wide;
const { name, ...rest } = seen;
console.log(name, show(rest), Object.keys(rest).length);

const { size, ...without } = seen;
console.log(size, show(without));

const small: Named = { name: "s" };
const { name: smallName, ...nothing } = small;
console.log(smallName, Object.keys(nothing).length, "size" in nothing, show({ size: 1, color: "blue", ...nothing }));
console.log(nothing.size, nothing.color);

function named({ name: shown, ...others }: Named): string {
  return shown + ":" + Object.keys(others).sort().join() + ":" + (others.size ?? "none");
}
console.log(named(wide), named(small), named({ name: "z", size: 3 }));

let left: Omit<Named, "name">, first: string;
({ name: first, ...left } = seen);
console.log(first, show(left));

const nested: { inner: Named; tag: string } = { inner: wide, tag: "t" };
const { inner: { name: deep, ...deepRest }, ...outer } = nested;
console.log(deep, show(deepRest), show(outer));

const { ...copy } = seen;
copy.name = "changed";
console.log(copy.name, seen.name, show(copy));

// The same object by two patterns that leave the same type.
interface Pair { a: number; b: number; x: number }
const pair: Pair = { a: 1, b: 2, x: 3 };
const noA: { x: number } = ((value: { a: number; x: number }): { x: number } => { const { a, ...r } = value; return a > 0 ? r : r; })(pair);
const noB: { x: number } = ((value: { b: number; x: number }): { x: number } => { const { b, ...r } = value; return b > 0 ? r : r; })(pair);
console.log(show(noA), show(noB));

// With a function among the fields, as the props of a component.
interface Props { title: string; onPress?: (at: number) => string; style?: string; disabled?: boolean }
function button({ title, onPress, ...props }: Props): string {
  return title + (onPress === undefined ? "" : onPress(1)) + show({ disabled: false, style: "plain", ...props });
}
function link({ title, ...props }: Props): string {
  return title + (props.onPress === undefined ? "-" : props.onPress(2)) + Object.keys(props).join();
}
const press = (at: number): string => "<" + at + ">";
console.log(button({ title: "ok", onPress: press }), button({ title: "no", style: "bold", disabled: true }));
console.log(link({ title: "ok", onPress: press }), link({ title: "no", style: "bold", disabled: true }));

class Point { x: number; y: number; z?: number; constructor(x: number, y: number) { this.x = x; this.y = y; } sum(): number { return this.x + this.y; } }
const { x, ...point } = new Point(1, 2);
console.log(x, show(point), Object.keys(point).join());

const taken = { "with-dash": 1, plain: 2, last: 3 };
const { "with-dash": dash, ...others } = taken;
console.log(dash, show(others));
for (const { a, ...each } of [pair, { a: 9, b: 8, x: 7 }]) console.log(a, show(each));

// The key that is taken may be calculated, once; a map leaves its other keys.
let asked = 0;
function key(): "a" | "b" { asked += 1; return asked === 1 ? "b" : "a"; }
const { [key()]: picked, ...leftOver } = pair;
console.log(picked, show(leftOver), asked);
const ages: Record<string, number> = { ana: 1, bia: 2 };
ages["caio"] = 3;
const { bia, ...people } = ages;
console.log(bia, show(people), people["ana"], people["bia"]);

// Another key of the same objects at each turn: what is known about a pair of shapes does not grow.
let total = 0;
for (let turn = 0; turn < 20000; turn++) {
  const { a, ...noFirst } = pair, { b, ...noSecond } = pair, { extra, ...plain } = wide;
  total += noFirst.b + noSecond.a + a + b + extra + plain.more.length;
}
console.log(total);
