// Two modules with the same `import * as path from "native:path"`: each declared its own object of the module under one
// name, and the compiler stopped at "duas declarações de topo com o mesmo nome: path".
import { console } from "native:console";
import "native:string";
import * as path from "native:path";
import { base, early } from "./native_namespace_two_modules_a.ts";

function local(path: string) {
  return path.length;
}

console.log(early, base("x/y.ts"), path.join("c", "d"), local("abc"));
