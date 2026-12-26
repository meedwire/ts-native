import { console } from "native:console";
import { setTimeout } from "native:timers";

// A program's top-level names that a woven runtime also uses internally (the
// timers kernel has `c`, `mmap`, `nowUs`, `lockCB`): each keeps its own binding.
// They used to be one binding ("Unresolved identifier: c", or a silent alias).
// Checked against Node.

const c = "user c";
const mmap = 3;
function nowUs(): string {
  return "user nowUs";
}
function lockCB(value: number): number {
  return value * 2;
}
setTimeout((): void => {
  console.log("timer " + c + " " + mmap + " " + nowUs() + " " + lockCB(21));
}, 1);
console.log("sync " + c + " " + mmap + " " + nowUs() + " " + lockCB(4));
