// The elements of a typed array read through `this` in a class that extends it, through a type parameter and through an intersection.
import { console } from "native:console";

class Frame extends Uint8Array {
  first(): number { return this[0] ?? -1; }
  put(at: number, value: number): void { this[at] = value; }
  bump(at: number): number { this[at]! += 250; return this[at]!++; }
  sum(): number { let total = 0; for (const value of this) total += value; return total; }
  listed(): string { return [...this].join(","); }
}
class Samples extends Float64Array {
  scale(by: number): void { for (let at = 0; at < this.length; at++) this[at]! *= by; }
}

const frame = new Frame(3);
frame[0] = 7;
frame.put(1, 300);
console.log(frame.first(), frame[1], frame.bump(0), frame[0], frame.sum(), frame.listed());

const samples = new Samples(2);
samples[0] = 0.5; samples[1] = 3;
samples.scale(1.5);
console.log(samples[0], samples[1]);

function head<T extends Uint8Array | Float64Array>(list: T): number { return list[0] ?? -1; }
function setLast<T extends Uint8Array>(list: T, value: number): T { list[list.length - 1] = value; return list; }
console.log(head(samples), head(frame), setLast(frame, 257)[2]);

type Tagged = Uint8Array & { readonly tag?: string };
const tagged: Tagged = new Uint8Array(2);
tagged[1] = 511;
console.log(tagged[1], tagged[0]);
