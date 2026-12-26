// Members of a class that are only types, or that are generic: a type parameter changes nothing of what runs, an overload signature has no
// body to run, and a `declare` field takes no place in the object.
import "native:string";
import { console } from "native:console";

class Base { constructor(readonly n: number) {} hi(): string { return "base" + this.n; } }
class A extends Base { declare readonly "~A": true; override hi(): string { return "A" + this.n; } static wrap(n: number): A { return new A(n); } }
class B extends Base { declare readonly "~B": true; override hi(): string { return "B" + this.n; } static wrap(n: number): B { return new B(n); } }
interface Kind<T extends Base> { wrap(n: number): T }
class Box {
  private made = 0;
  get<T extends Base>(kind: Kind<T>, n: number): T { this.made += 1; return kind.wrap(n); }
  same<T>(value: T): T { return value; }
  pair<A, B>(a: A, b: B): [A, B] { return [a, b]; }
  map<T, U>(list: readonly T[], f: (value: T) => U): U[] { const out: U[] = []; for (const one of list) out.push(f(one)); return out; }
  static of<T>(value: T): T[] { return [value]; }
  get count(): number { return this.made; }
  put(key: string, value: string): string;
  put(key: string, value: number): string;
  put(key: string, value: boolean): string;
  put(key: string, value: string | number | boolean): string {
    if (typeof value === "string") return key + "=s" + value;
    if (typeof value === "number") return key + "=n" + value;
    return key + "=b" + (value ? "yes" : "no");
  }
}
class More extends Box { override same<T>(value: T): T { return super.same(value); } }

function check(what: string, got: string, wanted: string): void { if (got !== wanted) throw new Error(what + ": " + got); }
const box = new Box(), more = new More();
check("a class as an argument", box.get(A, 1).hi() + more.get(B, 2).hi() + box.count + more.count, "A1B211");
check("super", more.same("x") + "y" + (more.same(5) + 1) + (box.same(1.5) * 2), "xy63");
const [p, q] = box.pair("k", 7);
check("two parameters", p + (q + 1) + box.map([1, 2, 3], (v) => "v" + v).join(), "k8v1,v2,v3");
check("static", "" + Box.of(3)[0], "3");
check("overloads", box.put("a", "b") + box.put("a", 2) + box.put("a", true), "a=sba=n2a=byes");
check("a field of the type only", Object.keys(new A(1)).join(), "n");
console.log("CLASS_GENERIC_METHODS_DONE");
