// x.toString() / x.valueOf() when x's type is a union with a primitive member:
// the primitive's own method when the value is one (ToString, the value
// itself), the object's method otherwise. A dynamic method call found no
// function on a primitive ("attempted to call non-function", undefined).
// Compared with Node.
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";

class Thing {
  toString(): string { return "thing"; }
  valueOf(): number { return 7; }
}

function primitives(value: string | number | boolean): string {
  return value.toString() + "/" + value.valueOf();
}

function mixed(chunk: string | Buffer): string {
  return chunk.toString() + "(" + chunk.length + ")";
}

function custom(value: number | Thing): string {
  return value.toString() + "/" + value.valueOf();
}

interface Holder {
  inner: { value: string | Buffer };
}

function chained(holder: Holder): string {
  return holder.inner.value.toString();
}

console.log(primitives(6) + " " + primitives("s") + " " + primitives(false));
console.log(mixed("abc") + " " + mixed(Buffer.from("xyz")));
console.log(custom(1.5) + " " + custom(new Thing()));
console.log(chained({ inner: { value: "a" } }) + " " + chained({ inner: { value: Buffer.from("b") } }));
const values: (string | number | boolean | Buffer)[] = [1, "a", true, Buffer.from("buf")];
let index = 0;
while (index < values.length) {
  const value = values[index]!;
  console.log("value " + index + "=" + value.toString());
  index += 1;
}
