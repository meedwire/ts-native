// The keys of an object made with a spread, its type inferred: the order of JavaScript. A key already in what is spread keeps its place there.
import { console } from "native:console"
import "native:string"
interface P { x: number; y: number }
class K { a = 1; b = 2; sum(): number { return this.a + this.b } }
const p: P = { x: 1, y: 5 }
const a = { ...p, x: 7 }, d = { ...p, z: 3, x: 9 }, e = { ...{ k: 1, w: 2 }, ...p, k: 4 }
console.log(Object.keys(a).join(), a.x + a.y, Object.keys(d).join(), d.x, d.y, d.z)
console.log(Object.keys(e).join(), e.k, e.w, e.x, e.y)
function inside(q: P): string { const r = { ...q, y: 2, x: 8 }; return Object.keys(r).join() + r.x + r.y }
console.log(inside(p))
const k = new K(), h = { ...k, b: 5, "c-d": 6 }
console.log(Object.keys(h).join(), h.a + h.b + h["c-d"])
function two(q: P, o?: { y: number; w: string }) { return { first: 0, ...q, ...o, y: 3 } }
const t1 = two(p), t2 = two(p, { y: 1, w: "w" })
console.log(Object.keys(t1).join(), t1.first + t1.x + t1.y, Object.keys(t2).join(), t2.w)
const list = [p, { x: 3, y: 4 }].map((one, i) => ({ ...one, i, x: one.x + 1 }))
console.log(list.map((one) => Object.keys(one).join() + one.x + one.y + one.i).join(" "))
let same: P = a
same = d
console.log(same.x, same.y)
