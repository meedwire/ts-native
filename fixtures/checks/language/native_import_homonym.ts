import { console } from "native:console";
import { createHash, randomBytes } from "native:crypto";
import { join as fillRandom } from "native:path";
import "native:string";

// What a `native:` import names is a constant of the program, and a runtime woven with it has names of its own: the TLS core, which the
// crypto runtime uses, has a `randomBytes` and a `fillRandom` too. Each one stays itself.
const one = randomBytes(8), other = randomBytes(8);
console.log(`${one.length} ${other.length} ${one.toString("hex") !== other.toString("hex")}`);
console.log(fillRandom("a", "b"));
console.log(createHash("sha256").update("abc").digest("hex").slice(0, 16));
