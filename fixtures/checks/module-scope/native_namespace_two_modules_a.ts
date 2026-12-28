import "native:string";
import * as path from "native:path";

// Runs before the body of the module that imports this one.
export const early = path.join("a", "b");
export const base = (name: string) => path.basename(name);
