import { console } from "native:console";

// A field initializer runs at construction wherever the field is declared —
// also after the constructor (it was skipped and the field read undefined).
// Checked against Node.

class Base {
  base: string = "b";
}
class Derived extends Base {
  first: number;
  constructor(first: number) {
    super();
    this.first = first;
    this.log = this.log + "+ctor";
  }
  describe(): string {
    return this.base + this.first + this.later + this.counter + " " + this.log;
  }
  later: string = "L";
  counter = 3;
  log = "init";
}
console.log("derived " + new Derived(1).describe());

class Plain {
  a: number;
  constructor(a: number) {
    this.a = a;
  }
  b: string = "x";
}
const plain = new Plain(5);
console.log("plain " + plain.a + plain.b);
console.log("FIELD_INITIALIZER_AFTER_CONSTRUCTOR_DONE");
