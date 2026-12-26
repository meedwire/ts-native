// `import * as common` in several modules: each module's namespace binding is
// its own. A function of a module that reads its namespace while that module's
// body runs (an `export const x = f()`) used to read the binding of the last
// module, still unset then (SIGSEGV), and afterwards the namespace of another
// module (the wrong value, silently). Here the entry imports the same module
// as `common` and an unrelated one as `other`; a second module imports the
// unrelated one as `common`. Compared with Node.
import { console } from "native:console";
import * as common from "./namespace_import_same_name_a.ts";
import { early, late } from "./namespace_import_same_name_b.ts";
import { flagOf } from "./namespace_import_same_name_c.ts";

console.log("entry common.flag = " + common.flag);
console.log("b early = " + early);
console.log("b late = " + late());
console.log("c flagOf = " + flagOf());
