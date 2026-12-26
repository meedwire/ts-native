import { console } from "native:console";
class Inner {
  text: string;
  value: number;
  constructor() { this.text = ""; this.value = 0; }
}
class Outer {
  child: Inner;
  items: { name: string; value: string }[];
  constructor() { this.child = new Inner(); this.items = [{ name: "first", value: "one" }, { name: "second", value: "two" }]; }
  set(text: string): void { this.child.text = text; this.child.value = 4; }
  find(name: string): string {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].name === name) return this.items[i].value;
    }
    return "missing";
  }
}
const outer = new Outer();
outer.set("hello");
if (outer.child.text !== "hello" || outer.child.value !== 4) throw new Error("nested assignment RHS clobbered");
if (outer.find("second") !== "two" || outer.find("none") !== "missing") throw new Error("class receiver AST/IR chain mismatch");
const assigned = (outer.child.text = "result");
if (assigned !== "result" || outer.child.text !== "result") throw new Error("assignment result clobbered");
console.log("CLASS_NESTED_ASSIGNMENT_PASS");
