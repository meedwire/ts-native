// An import alias with the name of another module's own top-level function
// (`import { g as f }`): the alias binds the other export, and the module's own
// `f` stays its own (g calls a's f, not itself). Also the swap, `f as g` with
// `g as f`, and an alias over a const. Compared with Node.
import { console } from "native:console";
import { g as f, f as g, label as name } from "./import_alias_same_name_a.ts";

const label = "main";

console.log("f() = " + f() + " (a.g)");
console.log("g() = " + g() + " (a.f)");
console.log("name = " + name + ", label = " + label);
