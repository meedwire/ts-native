import { console } from "native:console";

// The base classes of `Error` and the aliases of imports are source the compiler writes: no checker knows them, so none may be asked
// about their nodes. A parameter property in the constructor made it ask, and the compiler stopped.
class NotFound extends Error {
  constructor(readonly path: string) { super("no " + path); this.name = "NotFound"; }
}
try { throw new NotFound("/x"); } catch (e) {
  if (!(e instanceof NotFound) || e.path !== "/x" || e.message !== "no /x" || e.name !== "NotFound") throw new Error("GENERATED_SOURCE");
}
console.log("GENERATED_SOURCE_TYPES_PASS");
