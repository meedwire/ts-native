// String.prototype.repeat as in Node, built by doubling (linear memory:
// "a".repeat(1e7) used to take gigabytes): count truncated, 0/NaN empty,
// negative throws RangeError; padStart/padEnd fill through it. Compared with Node.
import { console } from "native:console";
import "native:string";
console.log("ab".repeat(0) + "|" + "ab".repeat(1) + "|" + "ab".repeat(5) + "|" + "ab".repeat(2.7) + "|" + "".repeat(3) + "|" + "x".repeat(NaN));
console.log("5".padStart(4, "0") + " " + "5".padEnd(6, "ab") + " " + "abc".padStart(2) + " " + "a".padStart(8, "xyz"));
const big = "a".repeat(10000000);
console.log("big " + big.length + " " + big.slice(9999998));
try { "a".repeat(-1); } catch (error) { console.log("negative " + (error instanceof RangeError)); }
