// An integer past 2^53 prints the shortest digits that read back, in console.log as in a template.
import { console } from "native:console";
import "native:string";
console.log(1152921504606847000, 1152921504606846976, 1e21, 123456789012345680000, -1152921504606847000, 9007199254740993);
const big = 1152921504606847000; console.log(big, `${big}`, big + 1, big / 2, 576460752303423500, 2 ** 60, 2 ** 59, 2 ** 53 + 1);
let k = 1; for (let i = 0; i < 70; i++) k *= 2; console.log(k, -k);
function run(a: number, b: number): string { return `${a + b} ${a - b} ${a * b} ${a / b} ${a % b} ${a + b === a} ${a + b > a}`; }
let p = 1; for (let i = 0; i < 53; i++) p *= 2;
console.log(run(p, 1)); console.log(run(-p, 1)); console.log(run(p, 3)); console.log(run(p * 2, 3));
let s = p; s += 1; s++; console.log(s); s = p; s++; s++; console.log(s === p, s);
let q = p * 32; console.log(q, q + 1, q * 2, q * 4, q * 8, q - 1, q * 3 + 1);
let sum = 0; for (let i = 0; i < 5; i++) sum += p - 1; console.log(sum);
console.log(p * 3 + 1, (p + 2) * 3, 94906267 * 94906267, 3037000500 * 3037000500);
const list = [p, 1]; list[0] += 1; console.log(list[0]);
const o = { v: p }; o.v++; console.log(o.v, o.v + 1);
