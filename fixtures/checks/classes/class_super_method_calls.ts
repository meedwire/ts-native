import { console } from "native:console";
import { Transport } from "./class_super_method_calls_base";

// super.m() must run the base method with the same `this` for every method,
// not only the first one, across levels and modules.
class Root {
  trace: string;
  constructor() { this.trace = ""; }
  first(): void { this.trace += "R.first "; }
  second(tag: string): number { this.trace += "R.second:" + tag + " "; return 2; }
  only(): void { this.trace += "R.only "; }
}
class Middle extends Root {
  depth: number;
  constructor() { super(); this.depth = 1; }
  second(tag: string): number { this.trace += "M.second "; return super.second(tag) + 10; }
}
class Leaf extends Middle {
  label: string;
  constructor() { super(); this.label = "leaf"; }
  first(): void { this.trace += "L.first "; super.first(); }
  second(tag: string): number { this.trace += "L.second "; return super.second(tag) + 100; }
  only(): void { this.trace += "L.only "; super.only(); }
}
const leaf = new Leaf();
leaf.first();
const total = leaf.second("x");
leaf.only();
if (leaf.trace !== "L.first R.first L.second M.second R.second:x L.only R.only " || total !== 112) {
  throw new Error("SUPER_CHAIN " + leaf.trace + total);
}
if (leaf.depth !== 1 || leaf.label !== "leaf") throw new Error("SUPER_FIELDS");

class Secure extends Transport {
  released: boolean;
  constructor() { super(); this.released = false; }
  open(ms: number): number { this.log += "S.open "; return super.open(ms * 2); }
  describe(): string { return "tls/" + super.describe(); }
  close(): void { super.close(); this.released = true; }
}
const secure = new Secure();
const opened = secure.open(10);
const description = secure.describe();
secure.close();
if (opened !== 21 || description !== "tls/tcp" || secure.log !== "S.open T.open T.close ") {
  throw new Error("SUPER_CROSS_MODULE " + opened + description + secure.log);
}
if (secure.closed !== true || secure.released !== true) throw new Error("SUPER_CROSS_MODULE_STATE");
const asBase: Transport = new Secure();
asBase.close();
if (asBase.closed !== true || (asBase as Secure).released !== true) throw new Error("SUPER_VIRTUAL_CLOSE");
class StaticBase {
  static label: string = "base";
  static count: number = 7;
  static first(): string { return "B.first"; }
  static second(): string { return "B.second:" + this.label; }
}
class StaticDerived extends StaticBase {
  static first(): string { return "D.first>" + super.first(); }
  static second(): string { return "D.second>" + super.second(); }
}
if (StaticDerived.first() !== "D.first>B.first" || StaticDerived.second() !== "D.second>B.second:base" ||
  StaticDerived.count !== 7) throw new Error("SUPER_STATIC");

// Many methods: binding each one allocates, so a view built from pool temps
// would run out of registers before the last method.
class Wide {
  hits: number;
  constructor() { this.hits = 0; }
  m0(): number { return this.hits += 1; }
  m1(): number { return this.hits += 2; }
  m2(): number { return this.hits += 4; }
  m3(): number { return this.hits += 8; }
  m4(): number { return this.hits += 16; }
  m5(): number { return this.hits += 32; }
  m6(): number { return this.hits += 64; }
  m7(): number { return this.hits += 128; }
  m8(): number { return this.hits += 256; }
  m9(): number { return this.hits += 512; }
  m10(): number { return this.hits += 1024; }
  m11(): number { return this.hits += 2048; }
}
class WideChild extends Wide {
  constructor() { super(); }
  m0(): number { return super.m0(); }
  m5(): number { return super.m5(); }
  m11(): number { return super.m11(); }
  all(): number {
    this.m0(); this.m1(); this.m2(); this.m3(); this.m4(); this.m5();
    this.m6(); this.m7(); this.m8(); this.m9(); this.m10(); return this.m11();
  }
}
if (new WideChild().all() !== 4095) throw new Error("SUPER_WIDE");
console.log("CLASS_SUPER_METHOD_CALLS_PASS");
