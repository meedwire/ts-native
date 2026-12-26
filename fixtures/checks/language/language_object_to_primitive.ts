// ToPrimitive in string conversions against Node: an instance's toString/valueOf,
// Array.prototype.toString, Error.prototype.toString, Buffer chunks joined with +=,
// templates and String() (they printed [object Object]/[object Array]).
import { console } from "native:console";
import { Buffer } from "native:buffer";
class Money {
  cents: number;
  constructor(cents: number) { this.cents = cents; }
  toString(): string { return "$" + this.cents / 100; }
}
class Counter {
  n: number;
  constructor(n: number) { this.n = n; }
  valueOf(): number { return this.n; }
}
const chunks: Buffer[] = [Buffer.from("hel"), Buffer.from("lo")];
let body = "";
for (const chunk of chunks) body += chunk;
const money = new Money(1250);
const counter = new Counter(7);
const list = [1, "two", null, [3, 4], undefined];
const error = new TypeError("bad thing");
const plain: object = { a: 1 };
console.log(body, "" + money, `${money}`, "c=" + counter, String(list), "" + error, `${plain}`, String(Buffer.from("hi")));
console.log("LANGUAGE_OBJECT_TO_PRIMITIVE_DONE");
