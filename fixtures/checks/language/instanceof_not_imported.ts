// `Map`, `Set` and `Date` come from a module: asked for in an `instanceof` with no import, the message says which.
import { console } from "native:console";
function kind(value: unknown): string { return value instanceof Map ? "map" : value instanceof Set ? "set" : value instanceof Date ? "date" : "other"; }
console.log(kind(1));
