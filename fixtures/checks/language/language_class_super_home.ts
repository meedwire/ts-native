// `super` resolves through the class that defines the method (its home), not
// through the receiver's class, and methods live once per class: inherited
// methods calling super across several levels, method identity between
// instances, super in getters, arrows, static methods and extracted methods.
import { console } from "native:console";

class A {
  tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  m(): string {
    return "A(" + this.tag + ")";
  }
  k(): string {
    return "kA";
  }
  get size(): number {
    return 1;
  }
  static s(): string {
    return "sA";
  }
}

class B extends A {
  m(): string {
    return "B>" + super.m();
  }
  get size(): number {
    return super.size + 10;
  }
  arrow(): string {
    const call = (): string => super.k();
    return "arrow>" + call();
  }
  static s(): string {
    return "sB>" + super.s();
  }
}

class C extends B {
  n(): string {
    return this.m();
  }
  k(): string {
    return "kC>" + super.k();
  }
}

class D extends C {
  m(): string {
    return "D>" + super.m();
  }
  get size(): number {
    return super.size + 100;
  }
}

const a = new A("a");
const b = new B("b");
const c = new C("c");
const d = new D("d");
console.log(a.m() + " " + b.m() + " " + c.m() + " " + d.m());
console.log(c.n() + " " + d.n());
console.log(a.k() + " " + c.k() + " " + d.k());
console.log("" + a.size + " " + b.size + " " + c.size + " " + d.size);
console.log(b.arrow() + " " + c.arrow() + " " + d.arrow());
console.log(A.s() + " " + B.s() + " " + C.s());

// One function per class: shared by the instances, distinct per override.
const c2 = new C("c2");
console.log("" + (c.m === c2.m) + " " + (c.k === c2.k) + " " + (b.m === c.m) + " " + (a.m === b.m) + " " + (b.k === a.k));

// An extracted method keeps its home: the receiver comes from call().
const extracted = d.m;
console.log(extracted.call(c) + " " + extracted.call(d));
const inherited = c.m;
console.log(inherited.call(d));

// Many instances, fields intact.
const many: C[] = [];
for (let index = 0; index < 50; index++) many.push(new C("x" + index));
let same = 0;
for (const item of many) if (item.m === c.m) same += 1;
console.log("same " + same + " " + many[49]!.m() + " " + (many[7] instanceof A) + " " + (many[7] instanceof D));
