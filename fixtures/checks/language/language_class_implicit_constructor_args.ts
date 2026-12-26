// A derived class without a constructor forwards its arguments to the base (the implicit
// constructor(...args) { super(...args) }); fields of the derived class still initialize.
import { console } from "native:console";
class Base {
  n: number;
  m: string;
  constructor(n: number, m: string) { this.n = n; this.m = m; }
}
class Derived extends Base {}
class Derived2 extends Base {
  extra = 1;
}
const d = new Derived(5, "x");
const e = new Derived2(6, "y");
console.log(d.n, d.m, e.n, e.m, e.extra);
console.log("LANGUAGE_CLASS_IMPLICIT_CONSTRUCTOR_ARGS_DONE");
