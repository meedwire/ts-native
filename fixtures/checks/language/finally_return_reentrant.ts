// The value of a `return` waits for the `finally`, which may enter the same function again.
import { console } from "native:console";
class Box { n: number; constructor(n: number) { this.n = n; } }
function nested(n: number): Box {
  try { return new Box(n); }
  finally { if (n > 0) nested(n - 1); }
}
function two(n: number): string {
  try {
    try { return `inner ${n}`; }
    finally { if (n > 0) two(n - 1); }
  } finally { if (n > 1) two(n - 2); }
}
function overridden(n: number): number {
  try { return n; }
  finally { if (n === 1) return overridden(5) + 100; }
}
function abandoned(): string {
  try { return "kept"; }
  finally {
    for (let i = 0; i < 1; i += 1) {
      try { return "abandoned"; }
      finally { break; }
    }
  }
}
// The `finally` is written once for each way out of the `try`.
function ways(n: number): string {
  let left = "";
  const label = (text: string): string => text + left;
  try {
    if (n === 0) return label("a");
    if (n === 1) return label("b");
    if (n === 2) return label("c");
    if (n === 3) return label("d");
  } finally {
    try { left = `${label("x")}${label("y")}${label("z")}`; }
    finally { left += label("w"); }
  }
  return label("e");
}
console.log(ways(0), ways(3), ways(4));
console.log(abandoned());
console.log(nested(3).n);
console.log(two(3));
console.log(overridden(1), overridden(2));
