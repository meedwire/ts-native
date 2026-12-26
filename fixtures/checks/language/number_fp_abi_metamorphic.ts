import { console } from "native:console";

// Metamorfico: cada funcao existe em duas copias identicas; a `e*` so e chamada direto (convencao FP), a `v*`
// e atribuida a um `const` e chamada pelo valor (Value). Os dois caminhos tem de dar a mesma resposta, bit a bit.

function show(x: number): string {
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  return "" + x;
}

function e1(a: number, b: number): number { return a * 0.5 + b / 3; }
function v1(a: number, b: number): number { return a * 0.5 + b / 3; }
function e2(x: number): number { return x > 1 ? x * 0.25 : x * x * 0.5; }
function v2(x: number): number { return x > 1 ? x * 0.25 : x * x * 0.5; }
function e3(x: number, y: number): number { return Math.sqrt(x * x + y * y) - Math.floor(x * 0.5); }
function v3(x: number, y: number): number { return Math.sqrt(x * x + y * y) - Math.floor(x * 0.5); }
function e4(n: number): number { return !(n > 0.5) || n > 1e300 ? n : e4(n * 0.5) + n * 0.25; }
function v4(n: number): number { return !(n > 0.5) || n > 1e300 ? n : v4(n * 0.5) + n * 0.25; }

const keep1 = v1;
const keep2 = v2;
const keep3 = v3;
const keep4 = v4;

const samples: number[] = [0, -0, 0.1, 0.5, 1, 1.5, -2.25, 1 / 3, 1e15, -1e-7, 7, 100.125, NaN, Infinity, -Infinity];
let bad = 0;
for (let i = 0; i < samples.length; i++) {
  for (let j = 0; j < samples.length; j++) {
    const a = samples[i]!;
    const b = samples[j]!;
    const r1 = show(e1(a, b)) === show(keep1(a, b));
    const r3 = show(e3(a, b)) === show(keep3(a, b));
    if (!r1 || !r3) {
      bad = bad + 1;
      console.log("DIFF", show(a), show(b));
    }
  }
  const a = samples[i]!;
  if (show(e2(a)) !== show(keep2(a))) { bad = bad + 1; console.log("DIFF2", show(a)); }
  if (show(e4(a)) !== show(keep4(a))) { bad = bad + 1; console.log("DIFF4", show(a)); }
}
console.log("metamorphic", bad);
console.log("e1", show(e1(3, 4)), show(e1(0.25, -0)), show(e1(NaN, 1)));
console.log("e4", show(e4(10)), show(e4(0.3)));
