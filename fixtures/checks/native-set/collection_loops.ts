import "native:string"
import { console } from "native:console"
import { Map } from "native:map"
import { Set } from "native:set"

const letters = new Set<string>(["q", "r"])
const counts = new Map<string, number>([["a", 1], ["b", 2], ["c", 3]])
const many = letters.size > 1

// A Set made from the iterator of a Map; what a `next()` took is gone.
const keys = counts.keys()
keys.next()
console.log(new Set<string>(counts.keys()).size, new Set<string>(keys).size)

// An iterator the program holds: a variable, a parameter, a choice.
const held = letters.values()
for (const value of held) console.log("held", value)
function walk(iterator: ReturnType<typeof counts.keys>): string {
  let text = ""
  for (const key of iterator) text += key
  return text
}
console.log(walk(counts.keys()))
for (const value of many ? letters.values() : letters.keys()) console.log("choice", value)
const part = counts.values()
for (const value of part) if (value === 2) break
for (const value of part) console.log("left", value)

// One of two kinds.
function pick(whole: boolean): Set<string> | string[] {
  return whole ? letters : ["x"]
}
for (const value of pick(true)) console.log("either", value)
for (const value of pick(false)) console.log("either", value)

// A receiver that is an assignment.
const lazy: { seen?: Set<string> } = {}
;(lazy.seen ??= new Set<string>()).add("t")
console.log(lazy.seen?.size ?? 0)

// The variable of the loop is one of outside.
let last = 0
for (last of [1, 2, 3]) if (last === 2) break
const box = { value: 0 }
for (box.value of [4, 5]) console.log("box", box.value)
let name = "", total = 0
for ([name, total] of [["x", 1], ["y", 2]] satisfies [string, number][]) console.log(name, total)
for (name of letters) console.log(name)
console.log(last, box.value, name)

async function load(): Promise<Set<string>> {
  return letters
}

async function main(): Promise<void> {
  for (const value of await load()) console.log("loaded", value)
  console.log((await load()).has("q"))
  for (const value of letters) {
    await null
    if (value === "q") continue
    console.log("waited", value)
  }
  outer: for (const [index, row] of [["a"], ["b"]].entries()) {
    for (const key of counts.keys()) {
      await null
      if (key === "b") continue outer
      console.log(index, row.join(), key)
    }
  }
  const rest = counts.entries()
  for (const entry of rest) {
    await null
    if (entry[0] === "b") break
  }
  for (const entry of rest) console.log("rest", entry[0], entry[1])
  for (last of [7, 8]) await null
  console.log(last)
  const [first] = await load()
  console.log(first)
}
void main()
// A typed array made from another is a copy: the refusal of an `Iterable` does not reach it.
const few = new Uint8Array([1, 2, 300]), copy = new Uint8Array(few), wide = new Float64Array(few), made = Uint8Array.from(few)
copy[0] = 9
console.log("bytes", few[0], copy[0], copy.length, wide[2], made[2])
