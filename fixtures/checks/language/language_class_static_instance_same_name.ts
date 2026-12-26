// A class may have a static and an instance method with the same name
// (Buffer.compare and buf.compare): they are distinct functions.
import { console } from "native:console";

class Pair {
  value: number;
  constructor(value: number) {
    this.value = value;
  }
  static compare(a: Pair, b: Pair): number {
    return a.value - b.value;
  }
  compare(other: Pair): number {
    return Pair.compare(this, other) * 10;
  }
  static make(value: number): Pair {
    return new Pair(value);
  }
  make(): string {
    return "instance " + this.value;
  }
}

const one = Pair.make(1);
const three = new Pair(3);
console.log(Pair.compare(one, three), one.compare(three), three.make());
console.log("LANGUAGE_CLASS_STATIC_INSTANCE_SAME_NAME_DONE");
