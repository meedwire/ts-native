// `using r = null` compiled and called `r.dispose` when the block ended (KNOWN_ISSUES 418).
import { console } from "native:console";
function none(): void { using held = null; console.log("body"); }
async function later(): Promise<void> { await using held = undefined; console.log("body"); }
none();
void later();
