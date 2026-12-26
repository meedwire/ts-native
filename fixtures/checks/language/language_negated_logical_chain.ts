// `!(a && b && f(x) === y)` in a branch, the `&&`/`||` result read after the
// flag, and a statically truthy left side: the flag never takes the register
// of the value it tests. On x86_64 (four pool temps) the `&&` chain leaked
// slots and the next truthiness flag was written over the value (KNOWN_ISSUES
// §99). Compared with Node.
import { console } from "native:console";

function one(): number { return 1; }
function g1(x: number): string { if (!(x >= 0 && Math.floor(x) === x)) return "g1-bad"; return "g1-ok"; }
function g2(x: number): string { if (!(x >= 0 && x <= 99 && one() === 1)) return "g2-bad"; return "g2-ok"; }
function g3(x: number): string { if (x >= 0 && x <= 99 && Math.floor(x) === x) return "g3-ok"; return "g3-bad"; }
function g6(x: number): string { if (!((x >= 0 && x <= 99) && Math.floor(x) === x)) return "g6-bad"; return "g6-ok"; }
function g7(x: number): string { if (!(x >= 0 && (x <= 99 && Math.floor(x) === x))) return "g7-bad"; return "g7-ok"; }
function g8(x: number): string { while (!(x >= 0 && x <= 99 && Math.floor(x) === x)) return "g8-bad"; return "g8-ok"; }
function g9(x: number): string { if (!(x >= 0 && x <= 0x10ffff && Math.floor(x) === 65)) return "g9-bad"; return "g9-ok"; }
console.log([g1(65), g2(65), g3(65), g6(65), g7(65), g8(65), g9(65)].join(" "));
console.log([g1(1.5), g3(1.5), g6(-1), g9(64)].join(" "));

function pick(a: number, b: string): string {
  const value = a > 0 && Math.floor(a) === a && b;
  const other = a < 0 || Math.floor(a) !== a || b + "!";
  return String(value) + " " + String(other) + " " + String(!(a > 0 && Math.floor(a) === a && b === "x"));
}
console.log(pick(3, "x") + " | " + pick(-3, "y") + " | " + pick(2.5, "z"));
