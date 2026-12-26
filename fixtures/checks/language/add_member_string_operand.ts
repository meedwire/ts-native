// `+` with a string read through a member (method call, property, getter,
// element, imported module's function) on the left and a boolean, number or
// null on the right concatenates. It used to add the string's pointer as an
// integer (garbage) or go through ToNumber (NaN). Compared with Node.
import path from "native:path";
import { console } from "native:console";
import "native:string";

class Box {
  label: string;
  constructor(label: string) {
    this.label = label;
  }
  get upper(): string {
    return this.label.toUpperCase();
  }
  name(): string {
    return "box:" + this.label;
  }
}

const o = {
  m(): string {
    return "ab";
  },
  s: "cd",
};
const box = new Box("x");
const list: string[] = ["e0", "e1"];
const flag = true;
const count = 7;

console.log(o.m() + true);
console.log(o.m() + 1);
console.log(o.m() + 2.5);
console.log(o.s + false);
console.log(o.s + null);
console.log(box.label + count);
console.log(box.upper + flag);
console.log(box.name() + 0);
console.log(list[1] + 3);
console.log(path.basename("/x/ab") + true);
console.log(path.basename("/x/ab") + 1);
console.log(path.sep + true);
console.log(true + o.m());
console.log(1 + o.s);
console.log(o.m() + true + 1);
console.log(1 + 2 + o.s);
