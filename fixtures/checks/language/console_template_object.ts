// console.log with a single template literal: the template is one string, so
// its spans go through ToString (an object's toString/valueOf, an array's
// join, an error's "Name: message"), as in Node. It printed the console's own
// "[object Object]" for any object instead. Compared with Node.
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";

class Thing {
  toString(): string { return "thing"; }
}

function chunk(value: string | Buffer): void {
  console.log(`chunk=${value} upper=${String(value).toUpperCase()}`);
}

const buffer = Buffer.from("buf");
console.log(`buffer=${buffer}`);
console.log(`thing=${new Thing()} array=${[1, 2, 3]} error=${new Error("boom")}`);
console.log(`plain=${{ a: 1 }} number=${1.5} bool=${true} nothing=${undefined}`);
chunk("text");
chunk(Buffer.from("bytes"));
