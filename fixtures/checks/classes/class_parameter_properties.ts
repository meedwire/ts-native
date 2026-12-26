// A constructor parameter with `readonly`, `public`, `private` or `protected` is a field: with a default, optional, in a derived class, in a class
// expression, next to declared fields and read by an interface. It compiled and the field was undefined. Output checked against Bun.
import { console } from "native:console"
import "native:string"
interface Shape { name: string }
class Base { constructor(protected readonly kind: string) {} label(): string { return this.kind + ":" + String(this.area()) } area(): number { return 0 } }
class Sq extends Base { constructor(private side: number, public opt = side * 2) { super("sq"); this.side = this.side + 1 } area(): number { return this.side * this.side } }
class Box { constructor(public value: number, readonly list: number[] = []) { this.list.push(value) } }
class Mixed { a = 1; constructor(public b: number, plain: string, public c: string) { this.a = plain.length + b } d = "d" }
function read(s: Shape): string { return s.name }
class N { constructor(public id: number, public name: string) {} }
class Plain { constructor(public id: number, public when?: string, readonly cb: () => number = () => id + 1) {} }
const s = new Sq(3)
console.log(s.label(), s.opt)
const bn = new Box(1.5); console.log(bn.value + 1, bn.list[0])
const m = new Mixed(2, "abc", "cc"); console.log(m.a, m.b, m.c, m.d, "a" in m, "b" in m, "plain" in m)
console.log(read(new N(1, "bia")))
const people = [new N(1, "a"), new N(2, "b")]; for (const p of people) console.log(p.name + String(p.id))
const p = new Plain(8, "x"); console.log(p.id, p.when, p.cb()); p.id += 1; console.log(p.id, p.cb())
const K = class { constructor(readonly z: number) {} }; console.log(new K(4).z)
class Named {
  constructor(readonly name: string, private count = 2, public tags?: string[]) {}
  total(): number { return this.count + 1 }
}
class Child extends Named {
  extra: string = this.name + "!"
  constructor(public id: number) { super("kid" + id, 5); console.log("body", this.id, this.name) }
}
const n = new Named("ana")
console.log(n.name, n.total(), n.tags === undefined)
const c = new Child(7)
console.log(c.name, c.id, c.extra, c.total())
// A default that is a function moves the parameters to a record: the field gets the default all the same.
class Player { constructor(readonly told: (step: string) => string = (step) => step + "/" + String(turns), readonly turns = 7) {} }
class Loud extends Player { constructor(readonly tag: string = "e", public size = 2) { super(); this.grow = () => { size += 1; return tag + String(size) } } grow: () => string }
const quiet = new Player(), given = new Player((step) => step + "!", 3), loud = new Loud()
console.log(quiet.told("a"), quiet.turns, given.told("b"), given.turns, loud.tag, loud.size, loud.grow(), loud.size, loud.told("c"))
