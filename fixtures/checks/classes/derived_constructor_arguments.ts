/**
 * A derived constructor runs, with its own arguments, and passes different ones
 * to super, through three levels. On ARMv7 the binding of the constructor chain
 * held more registers than the pool has: `new Derived(...)` called the base
 * constructor directly with the derived arguments, and the derived body never ran.
 */
import "native:string";
import { console } from "native:console";

let trace = "";
class Root {
  a: string; b: string;
  constructor(a: string, b: string) { trace = trace + "R(" + a + "," + b + ")"; this.a = a; this.b = b; }
  describe(): string { return "root:" + this.a + this.b; }
}
class Middle extends Root {
  c: string;
  constructor(x: string, y: string, z: string) {
    super(z, x + y);
    trace = trace + "M";
    this.c = x;
  }
  describe(): string { return "middle>" + super.describe(); }
}
class Leaf extends Middle {
  d: number;
  constructor(p: string, q: number) {
    super(p, "q" + q, "Z");
    trace = trace + "L";
    this.d = q * 2;
  }
  describe(): string { return "leaf>" + super.describe(); }
}
const leaf = new Leaf("p", 21);
const summary = trace + " " + leaf.a + "," + leaf.b + "," + leaf.c + "," + leaf.d + " " + leaf.describe();
const wanted = "R(Z,pq21)ML Z,pq21,p,42 leaf>middle>root:Zpq21";
console.log(summary === wanted ? "DERIVED_CONSTRUCTOR_ARGUMENTS_PASS" : "DERIVED_CONSTRUCTOR_ARGUMENTS_FAIL " + summary);
