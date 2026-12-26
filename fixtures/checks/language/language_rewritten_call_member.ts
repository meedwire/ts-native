// A string method on a call the lowering rewrites (`String(x)` is `"" + x`,
// `Boolean(x)` is `!!x`): the member still resolves to the string method of
// its source (the AST and the IR receivers differ in kind; KNOWN_ISSUES §105).
// Compared with Node.
import { console } from "native:console";
import { Buffer } from "native:buffer";
import "native:string";

const chunk: unknown = Buffer.from("HTTP/1.1 200 OK\r\nX: y");
console.log(String(chunk).split("\r\n")[0]);
console.log(String(chunk).split("\r\n").length);
console.log(String(42).padStart(5, "0") + " " + String(3.5).indexOf(".") + " " + String(true).toUpperCase());
const value: unknown = 7;
console.log(String(value).repeat(3) + " " + String(value).length + " " + String(Boolean(value)).slice(0, 2));
console.log(String(chunk).toLowerCase().split(" ")[0] + "|" + String(chunk).trim().endsWith("y"));
