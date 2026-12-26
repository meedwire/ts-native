import { console } from "native:console"
import { Map } from "native:map"
import { Set } from "native:set"

function count(values: Iterable<number>): number {
  let total = 0
  for (const value of values) total += value
  return total
}
const seen = new Set<number>([3, 5])
const byName = new Map<string, number>([["a", 1]])
console.log(count([1, 2]), count([...seen]), Array.from(seen).length)
console.log(count(seen))
console.log(count(byName.values()))
const bytes = new Uint8Array(seen)
console.log(count(new Uint8Array([1, 2])))
const text: Iterable<string> = "hé"
const has = seen.has
const { get } = byName
console.log(byName["get"]("a"), byName["size"], seen.has(3))
console.log(Float64Array.from([1, 2]).length)
