// The places where `using` still does not compile, each with what to write (KNOWN_ISSUES 472).
import { console } from "native:console";
class Held { [Symbol.dispose](): void { console.log("free"); } }
using whole = new Held();
function loop(): void { for (using held = new Held(); ;) { console.log(held instanceof Held); break; } }
function walk(): void { using values = [1, 2].values(); console.log(values.next().value); }
const copy = { ...{ a: 1, [Symbol.dispose](): void { console.log("free"); } } };
loop(); walk();
console.log(whole instanceof Held, copy.a);
