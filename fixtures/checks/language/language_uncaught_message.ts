// A throw nobody catches says what was thrown: the name and message of the error.
import { console } from "native:console";
import "native:string";
class Refused extends Error { constructor(readonly why: string) { super("refused: " + why); this.name = "Refused"; } }
const parts = "a,b".split(",");
console.log("before", parts.length);
throw new Refused("no " + parts[1]!.toUpperCase());
