// A method of a Map or a Set that `?:` or `??` chose. Found by seed 1, 2026-12-25; the calls threw "(intermediate value).get is not a function".
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
console.log("program method-of-chosen-map");
let steps = 0;
function yes(): boolean { steps++; return steps > 0; }
function mapOf(key: string, value: number): Map<string, number> { const out = new Map<string, number>(); out.set(key, value); return out; }
function setOf(value: number): Set<number> { const out = new Set<number>(); out.add(value); return out; }
class Held { value = (!yes() ? mapOf("a", 1) : mapOf("b", 7)).get("b") ?? 0; }
function said(name: string, run: () => string): void { try { console.log(name + " " + run()); } catch (error) { console.log(name + " threw " + (error instanceof Error ? error.message : "?")); } }
said("field", () => String(new Held().value));
said("get", () => String((!yes() ? mapOf("a", 1) : mapOf("b", 7)).get("b")));
said("has", () => String((yes() ? mapOf("a", 1) : mapOf("b", 7)).has("a")));
said("size", () => String((yes() ? mapOf("a", 1) : mapOf("b", 7)).size));
said("set", () => String((yes() ? setOf(1) : setOf(2)).has(1)));
said("nullish", () => { const none: Map<string, number> | null = yes() ? null : mapOf("a", 3); return String((none ?? mapOf("a", 4)).get("a")); });
