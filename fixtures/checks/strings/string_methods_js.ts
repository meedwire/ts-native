import { console } from "native:console";
import "native:string";

// toLowerCase/toUpperCase, trim*, split, repeat, padStart/padEnd,
// replace/replaceAll (string patterns) and at, with JavaScript's results on
// ASCII text. Checked against Node.

const line = "GET /index.html HTTP/1.1";
const parts = line.split(" ");
console.log("split " + parts.length + " [" + parts[0] + "] [" + parts[1] + "] [" + parts[2] + "]");
console.log("split limit " + "a,b,c".split(",", 2).join("|") + " empty " + "".split(",").length + " chars " + "abc".split("").join("-"));
console.log("split edges " + ",a,,b,".split(",").length + " whole " + "abc".split("x").length);
console.log("case " + "Content-Type".toLowerCase() + " " + "keep-alive".toUpperCase() + " " + "MiXeD 123".toLowerCase());
console.log("trim [" + "  x y \t\n".trim() + "] [" + "  left".trimStart() + "] [" + "right  ".trimEnd() + "]");
console.log("pad " + "7".padStart(3, "0") + " " + "7".padEnd(3, "-") + " " + "abc".padStart(2) + " [" + "x".padStart(3) + "]");
console.log("repeat " + "ab".repeat(3) + " [" + "z".repeat(0) + "]");
console.log("replace " + "a-b-c".replace("-", "+") + " " + "a-b-c".replaceAll("-", "+") + " " + "abc".replace("x", "y"));
console.log("at " + "hello".at(0) + " " + "hello".at(-1) + " " + "hello".at(9));
console.log("STRING_METHODS_JS_DONE");
