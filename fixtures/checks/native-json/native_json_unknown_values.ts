import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";

interface User { name: string; age: number }
function isUser(v: unknown): v is User { return typeof v === "object" && v !== null && "name" in v && typeof v.name === "string" && "age" in v && typeof v.age === "number"; }
function describe(user: User): string { return `${user.name} ${user.age + 1}`; }
function show(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return `[${v.map((one: unknown) => show(one)).join()}]`;
  if (typeof v === "object") return `{${Object.entries(v).map(([k, one]) => `${k}:${show(one)}`).join()}}`;
  return `${typeof v} ${String(v)}`;
}
const text = '{"age":41,"extra":[1,-2.5e3,"é\\u00e9\\n",{}, []],"name":"Ana","b":null,"t":true,"f":false,"a":{"b":{"c":1}}}';
const v: unknown = JSON.parse(text);
console.log(show(v));
if (isUser(v)) console.log(describe(v), Object.hasOwn(v, "age"), "nada" in v);
if (typeof v === "object" && v !== null) { const copy = { ...v }; console.log(Object.keys(copy).join(), Object.values(v).length); }
const list: unknown = JSON.parse('[{"name":"x","age":1},{"name":"y","age":2}]');
console.log(Array.isArray(list), Array.isArray(list) ? list.length : -1);
if (Array.isArray(list)) for (const one of list) if (isUser(one)) console.log(describe(one));
// The same text twice gives two objects.
const a: unknown = JSON.parse('{"n":1}'), b: unknown = JSON.parse('{"n":1}');
if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) { Object.assign(a, { n: 2 }); console.log(a === b, show(a), show(b)); }
console.log(show(JSON.parse('{"k":1,"k":2,"":3}')), show(JSON.parse(' "só texto" ')), show(JSON.parse("12")), show(JSON.parse("null")));
console.log(show(JSON.parse(text, (key: string, value: unknown) => (key === "extra" || key === "b" ? undefined : typeof value === "number" ? value * 2 : value))));
for (const bad of ["", "{", "[1,]", '{"a":1,}', "tru", "1 2", '{"a" 1}', '"\\x"', "01"]) { try { JSON.parse(bad); console.log("aceitou", bad); } catch (error) { console.log(bad, error instanceof SyntaxError); } }
