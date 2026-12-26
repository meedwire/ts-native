// Module A imports native:path as `path`; module B declares a top-level `path`.
// The top-level scope is flat: A's function read B's string after B ran. The
// collision detector now counts native import bindings, so B's declaration is
// renamed and each module keeps its own `path`. Compared with Node.
import { console } from "native:console";
import { joined } from "./native_import_binding_vs_declaration_a.ts";
import { described } from "./native_import_binding_vs_declaration_b.ts";
import "native:string";

console.log(joined("x"));
console.log(described());
console.log(joined("y"));
