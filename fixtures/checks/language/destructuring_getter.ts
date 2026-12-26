// Destructuring calls getters: `const { signal } = controller` (a runtime class)
// and a program class's accessor, in a declaration, an assignment pattern, a
// parameter, with a rename and a default. It read the field by name and got
// undefined. Checked against Node.
import { console } from "native:console";
import "native:string";

class Box {
  private stored: number;
  reads: number;
  constructor(value: number) {
    this.stored = value;
    this.reads = 0;
  }
  get value(): number {
    this.reads += 1;
    return this.stored * 2;
  }
  get missing(): number | undefined {
    return undefined;
  }
}

const box = new Box(21);
const { value, missing = 7 } = box;
console.log(value, missing, box.reads);

let renamed = 0;
({ value: renamed } = box);
console.log(renamed, box.reads);

function read({ value: inner }: Box): number {
  return inner + 1;
}
console.log(read(box), box.reads);

const controller = new AbortController();
const { signal } = controller;
console.log(typeof signal, signal === controller.signal, signal.aborted);
controller.abort();
console.log(signal.aborted);
