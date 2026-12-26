// A binding captured by a closure keeps its own value when a top-level
// function, const or class has the same name. The closure reads it from its
// environment record, whose shape hint was written in the scope that created
// the record: the hint's `Identifier name` must not be resolved again where
// the closure runs (there `name` is the top-level function: "[function]", a
// number-to-text on a pointer, a class or a return type of another binding).
// One line per consumer of the type: concatenation, template, typeof, ==,
// method call, call of a captured callback, `new` of a captured class.
// Compared with Node.
import { console } from "native:console";
import "native:string";

function name(x: number): void {
  console.log("top " + x);
}
function count(n: number): number {
  return n * 2;
}
const limit = 10;
class Box {
  v: number;
  constructor(v: number) {
    this.v = v;
  }
}

function concat(name: string): string {
  const f = (): string => "a1 " + name;
  return f();
}
function template(name: string): string {
  const f = (): string => `a2 ${name}!`;
  return f();
}
function typeOf(name: string): string {
  const f = (): string => typeof name;
  return f();
}
function equality(name: string): string {
  const f = (): string => (name == "x" ? "eq" : "ne") + (name === "y" ? " is-y" : " not-y");
  return f();
}
function method(name: string): string {
  const f = (): string => name.toUpperCase() + name.length;
  return f();
}
function callback(count: (s: string) => string): string {
  const f = (): string => count("q") + "!";
  return f();
}
function numericConst(limit: string): string {
  const f = (): string => "lim " + limit + "/" + limit.length;
  return f();
}
function construct(Box: new (v: number) => { v: number }): number {
  const f = (): number => new Box(5).v;
  return f();
}
function twoLevels(name: string): string {
  const f = (): (() => string) => (): string => "two " + name;
  return f()();
}
function loopVariable(): string {
  const fs: Array<() => string> = [];
  for (let name = 0; name < 2; name++) fs.push((): string => "loop " + name);
  return fs[0]!() + " " + fs[1]!();
}
function caught(): string {
  try {
    throw new Error("boom");
  } catch (name) {
    const f = (): string => "catch " + (name instanceof Error ? name.message : "?");
    return f();
  }
}
function localConst(): string {
  const name = "loc";
  const f = (): string => "l " + name;
  return f();
}
class Other {
  v: number;
  constructor(v: number) {
    this.v = v * 10;
  }
}

console.log(concat("x"));
console.log(template("x"));
console.log(typeOf("x"));
console.log(equality("x"));
console.log(method("abc"));
console.log(callback((s: string): string => "cb" + s));
console.log(numericConst("big"));
console.log(construct(Other));
console.log(twoLevels("deep"));
console.log(loopVariable());
console.log(caught());
console.log(localConst());
name(count(limit) + new Box(1).v);
