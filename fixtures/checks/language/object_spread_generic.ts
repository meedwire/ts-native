// `{ ...a, ...b }` where the type is a type parameter: the copy keeps the shape of the object it copies (KNOWN_ISSUES §616). Compared with Node.
import { console } from "native:console"
import "native:string"
interface State { n: number; name: string; list: number[]; note?: string; add(by: number): number }
function join<T>(a: T, b: Partial<T>): T { return { ...a, ...b } }
function copy<T>(a: T): T { return { ...a } }
function after<T extends object>(a: T): T & { more: number } { return { ...a, more: 1 } }
function before<T extends object>(a: T): { more: number } & T { return { more: 1, ...a } }
function two<A, B>(a: A, b: B): A & B { return { ...a, ...b } }
function show(o: unknown): string { return typeof o === "object" && o !== null ? Object.entries(o).map(([key, value]): string => key + "=" + (typeof value === "function" ? "f" : String(value))).join("&") : String(o) }
const first: State = { n: 1, name: "a", list: [1], add: (by) => by + 1 }
const second = join(first, { n: 2 }), third = join(second, { note: "x" }), fourth = join(third, { name: "b", list: [1, 2] })
console.log(show(first), first.n, "note" in first)
console.log(second.n, second.name, second.list === first.list, second.add(1), "note" in second, second.note)
console.log(third.note, "note" in third, "note" in second, "note" in first)
console.log(fourth.n, fourth.name, fourth.list.length, fourth.note, third.name, third.list.length)
// Each copy is its own object, and changing one leaves the others.
const same = copy(fourth)
same.n = 9
delete same.note
console.log(same === fourth, same.n, fourth.n, "note" in same, "note" in fourth, fourth.note)
console.log(show(after({ a: 1, b: "t" })), show(before({ a: 1, more: 5 })), show(two({ a: 1 }, { a: 2, b: 3 })), show(two({ a: 1, b: 1 }, { b: undefined })))
// More than the type says goes along, also a key that was added later.
const wide = { n: 1, extra: "e" }, narrow: { n: number } = wide
console.log(show(copy(narrow)), show(join(narrow, { n: 3 })))
const map: Record<string, number> = { k: 1 }
map["w"] = 2
const maps = copy(map)
maps["z"] = 3
console.log(show(map), show(maps), show(join(map, { k: 5 })))
const grown = copy<Record<string, number>>({ a: 1 })
grown["b"] = 2
console.log(show(grown), show(copy(grown)))
// An instance gives its fields and not its methods; an accessor gives what it answers; a list and a text give their places.
class Item { size = 2; #hidden = 3; get double(): number { return this.size * this.#hidden } twice(): number { return this.size * 2 } }
const item = copy(new Item())
console.log(show(item), item instanceof Item, "twice" in item, "double" in item)
let reads = 0
const lazy = { base: 2, get value() { reads += 1; return this.base * 10 } }, still = copy(lazy)
lazy.base = 3
console.log(show(still), reads)
console.log(lazy.value, still.value)
console.log(show(two(["p", "q"], { c: 1 })), show(two("hi", { c: 1 })), show(two(null, { c: 1 })), show(two({ c: 1 }, undefined)), show(two(null, undefined)))
console.log(show(copy({})), show(two({}, { a: 1 })), show(two({ a: 1 }, {})))
// Object.assign still gives back the object it was given.
const target = {}, given = Object.assign(target, { a: 1, b: "t" })
console.log(target === given, show(target))
// Many, with the objects that one of them holds, so that the copies outlive a collection.
let state = first
const kept: State[] = []
for (let i = 0; i < 60000; i++) { state = join(state, { n: i, list: [i, i + 1] }); if (i % 200 === 0) kept.push(state) }
console.log(kept.length, kept.every((one, i) => one.n === i * 200 && one.list[1] === i * 200 + 1 && one.name === "a" && one.add(1) === 2), state.n)
// A type parameter with a limit: what the limit says does not lay out the copy, which has the fields and the order of the source.
function limited<T extends { id: string }>(a: T, b: Partial<T>): T { return { ...a, ...b } }
function part<T extends object>(a: Partial<T>): Partial<T> { return { ...a } }
const row = limited({ size: 1, id: "r", tag: "t" }, { size: 2 })
console.log(show(row), row.id, row.size, show(part<State>({ note: "p" })), show(limited<{ id: string; gone?: number }>({ id: "x" }, {})))
// What is not a plain object, and keys that are places.
console.log(show(two(() => 1, { c: 1 })), show(two(5, { c: 1 })), show(two(true, { c: 1 })), show(copy({ 2: "b", 1: "a", x: "c" })), show(two({ b: 1, 3: 1 }, { 1: 2 })))
// The lists of an object leave out the fields that are absent.
const some: { b: string; c?: string; gone?: number; __class?: number; _x?: number } = { b: "b", c: undefined }
console.log(Object.keys(some).join(), Object.values(some).length, show(some))
some._x = 2
console.log(Object.keys(some).join(), Object.values(some).join(), Object.keys({ "10": 1, "9": 1, "01": 1, "4294967295": 1, "4294967294": 1, "12345678901": 1 }).join())
