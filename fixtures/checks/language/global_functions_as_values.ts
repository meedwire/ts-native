// The global functions read as values (`xs.map(Number)`, `.map(String)`,
// `.filter(Boolean)`, `const f = parseFloat`) are the functions their calls
// lower to, and Number's constants are literals. Compared with Node.
import { console } from "native:console";
import "native:string";

const nums = "1.2.3.4".split(".").map(Number);
console.log("nums " + nums.join(",") + " sum " + (nums[0]! + nums[3]!));
const texts = [1, 2.5, true].map(String);
console.log("texts " + texts.join("|"));
const kept = [0, 1, "", "a", null].filter(Boolean);
console.log("kept " + kept.length);
const pf = parseFloat;
const pi = parseInt;
console.log("pf " + pf("3.25abc") + " pi " + pi("0x1f") + " decode " + ["a%20b"].map(decodeURIComponent).join(""));
console.log("typeof " + typeof Number + " " + typeof String + " " + typeof Boolean);
console.log("max " + Number.MAX_SAFE_INTEGER + " min " + Number.MIN_SAFE_INTEGER + " eps " + Number.EPSILON);
console.log("value " + Number.MAX_VALUE + " tiny " + Number.MIN_VALUE);
console.log("inf " + Number.POSITIVE_INFINITY + " " + Number.NEGATIVE_INFINITY + " nan " + Number.NaN + " isNaN " + Number.isNaN(Number.NaN));
