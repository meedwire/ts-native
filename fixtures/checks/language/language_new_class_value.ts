// `new C(...)` where C is a class held as a value: in an object (an option),
// returned by a function, chosen by a condition, through a namespace import,
// a subclass with or without its own constructor, and `new` of a plain
// function value. The instance has its fields, methods, accessors and
// `instanceof`. Before, the class object was called as a function and the
// "instance" had no field nor method. Compared with Node.
import { console } from "native:console";
import "native:string";
import * as shapes from "./class_value_shapes.ts";

class Base {
  value: number;
  label: string;
  constructor(value: number, label: string = "base") {
    this.value = value;
    this.label = label;
  }
  get doubled(): number { return this.value * 2; }
  describe(): string { return this.label + ":" + this.value; }
}

class Child extends Base {
  constructor(value: number) { super(value + 1, "child"); }
  describe(): string { return "child " + super.describe(); }
}

class Implicit extends Base {
  extra: number = 7;
}

const options: Record<string, typeof Base> = { request: Base, response: Child };
const fromOption = new options["request"]!(3);
console.log("option " + fromOption.describe() + " " + fromOption.doubled + " " + (fromOption instanceof Base));

function pick(child: boolean): typeof Base {
  return child ? Child : Base;
}
const picked = pick(true);
const built = new picked(10);
console.log("returned " + built.describe() + " " + built.doubled + " " + (built instanceof Child) + " " + (built instanceof Base));

const Ctor = Math.random() < 2 ? Implicit : Base;
const implicit = new Ctor(4, "implicit");
console.log("implicit " + implicit.describe() + " " + (implicit instanceof Implicit) + " " + (implicit instanceof Implicit ? implicit.extra : -1));

const circle = new shapes.Circle(2);
const ring = new shapes.Ring(3, 1);
console.log("namespace " + circle.area() + " " + ring.area() + " " + (ring instanceof shapes.Circle));

const classes: (typeof shapes.Circle)[] = [shapes.Circle, shapes.Ring];
let total = 0;
for (const Shape of classes) total += new Shape(2).area();
console.log("loop " + total);
