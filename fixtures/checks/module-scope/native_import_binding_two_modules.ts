// Two modules import native:path as `path`. The top-level scope is flat, so A's
// function read B's binding, which was still empty while A's top-level code ran
// (SIGSEGV): native import bindings are now all bound before any module body,
// as ES links every import before evaluating. Compared with Node.
import { console } from "native:console";
import { first } from "./native_import_binding_two_modules_a.ts";
import { resolved } from "./native_import_binding_two_modules_b.ts";
import "native:string";

console.log("first " + first);
console.log("resolved " + resolved("x/../y"));
