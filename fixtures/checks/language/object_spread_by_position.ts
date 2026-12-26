// `{ ...x }` between objects of known shapes copies by position, not by key text: the same result as by name. Compared with Node.
import { console } from "native:console"
import "native:string"
interface Order { id: string; total: number; paid: boolean; status: string; note?: string; table?: number }
interface Moved { status: string; table?: number; id: string; note?: string; total: number; paid: boolean; extra?: string }
interface Narrow { id: string; total: number }
const full: Order = { id: "a", total: 1.5, paid: true, status: "new", note: "n", table: 7 }
const bare: Order = { id: "b", total: -3, paid: false, status: "old" }
function show(o: object): string { return Object.entries(o).map((e: [string, unknown]): string => e[0] + "=" + String(e[1])).sort().join("&") }
// The absent optional fields of the source do not erase the ones already there, and a field holding undefined does.
const kept: Order = { ...full, ...bare }
console.log(show(kept), "note" in kept, kept.table)
const erased: Order = { ...full, ...{ note: undefined } }
console.log(show(erased), "note" in erased, erased.note === undefined)
// A literal that is spread has only the fields it writes, whatever the condition around it.
function change(order: Order, status: string | null): Order { return { ...order, ...(status !== null ? { status } : {}), ...(order.total > 1 && { note: "big" }) } }
console.log(show(change(full, "done")), show(change(bare, null)), show(change({ ...bare, total: 2 }, null)))
const none: Order = { ...bare }
console.log(show(none), "note" in none, "table" in none)
// The same fields in another order, with one more.
const moved: Moved = { ...full, extra: "e" }, back: Order = { ...moved, id: "c" }
console.log(moved.status, moved.table, moved.id, moved.total, moved.extra, back.id, back.total, back.note)
// Wider than the type: what the type does not say goes along.
const wide: Narrow = full, copy: Narrow = { ...wide, total: 9 }
console.log(show(copy))
// The copy is another object, and what is inside is the same.
interface Tree { name: string; leaf: { size: number }; go: (by: number) => number }
const tree: Tree = { name: "t", leaf: { size: 1 }, go: (by) => by * 2 }, twin: Tree = { ...tree, name: "u" }
twin.leaf.size = 5
console.log(tree.name, twin.name, tree.leaf.size, twin.go(4), tree.leaf === twin.leaf)
// Values from left to right, after what was spread before them.
const seen: string[] = []
function mark<T>(name: string, value: T): T { seen.push(name); return value }
const more: { a?: number } = { a: 5 }
const ordered = { a: mark("a", 1), ...mark("x", { b: 2, c: 3 }), c: mark("c", 4), ...mark("y", more), d: mark("d", 6) }
console.log(seen.join(""), show(ordered), Object.keys(ordered).join())
// An instance gives its fields, a map of texts gives its keys, a list its places.
class Item { size = 1; name = "i"; twice(): number { return this.size * 2 } }
const item = { ...new Item(), name: "j" }, map: Record<string, number> = { k: 1 }
map["w"] = 2
console.log(show(item), show({ ...map, k: 3 }), show({ ...["p", "q"] }))
// Object.assign goes the same way and gives back what it was given.
const target: Order = { ...bare }, given = Object.assign(target, full, null, { total: 8 })
console.log(show(target), given === target)
// Many, so that the copies outlive a collection.
let list: Order[] = []
for (let i = 0; i < 30000; i++) { const one: Order = { ...(i % 2 === 0 ? full : bare), id: "n" + String(i), total: i }; if (i % 100 === 0) list.push(one) }
console.log(list.length, list[299]!.id, list[299]!.total, show(list[1]!), list.filter((o) => o.note === "n").length)
