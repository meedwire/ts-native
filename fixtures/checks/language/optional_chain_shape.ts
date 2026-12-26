import { console } from "native:console";
// `obj?.member` reads the member the object has, not the slot its type would give it: a class declares fields between its methods, and an
// object with more fields than the type is a value of the type.
class Panel {
  width = 1;
  first(): string { return "first"; }
  grow(by: number): number { this.width += by; return this.width; }
  between = 7;
  last(): string { return `last ${this.width} ${this.between}`; }
}
class Holder {
  panel: Panel | undefined = undefined;
  grow(by: number): number | undefined { return this.panel?.grow(by); }
  last(): string { return this.panel?.last() ?? "none"; }
}
const holder = new Holder();
console.log(holder.grow(2), holder.last());
holder.panel = new Panel();
console.log(holder.panel?.first(), holder.grow(2), holder.last(), holder.panel?.between);

interface Named { name: string; age: number }
const wide = { extra: "extra", age: 3, name: "wide" };
const exact: Named = { name: "exact", age: 4 };
const all: (Named | undefined)[] = [wide, exact, undefined];
for (const one of all) console.log(one?.name, one?.age);
interface Pair { left: string; right: string }
const longer = { middle: "middle", right: "right", left: "left" };
function swap(pair: Pair, key: "left" | "right", value: string): string { pair[key] = value; return pair[key]; }
console.log(swap(longer, "left", "L"), swap({ left: "a", right: "b" }, "right", "R"), longer.middle, longer.left, longer.right);
