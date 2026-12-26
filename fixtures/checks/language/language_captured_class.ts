// A class declared inside a function, a block or a loop body that a closure
// captures lives in the environment record: `new` of it, direct or from the
// closure, runs its constructor and gives it its methods, inherited ones and
// overrides included. Compared with Node.
import { console } from "native:console";

class Base {
  label: string;
  constructor(label: string) {
    this.label = label;
  }
  hook(): string {
    return "base:" + this.label;
  }
  run(): string {
    return this.hook() + "!";
  }
}

function inFunction(): void {
  let hooks = 0;
  class Point {
    x: number;
    constructor(x: number) {
      this.x = x;
    }
    double(): number {
      return this.x * 2;
    }
  }
  class Child extends Base {
    hook(): string {
      hooks++;
      return "child(" + super.hook() + ")";
    }
  }
  const direct = new Point(1);
  console.log("function direct " + direct.x + " " + direct.double());
  const later = (): void => {
    const p = new Point(2);
    console.log("function closure " + p.x + " " + p.double());
    const child = new Child("c");
    console.log("function child " + child.label + " " + child.run() + " hooks=" + hooks);
  };
  later();
}
inFunction();

{
  class Block {
    v = 7;
  }
  const make = (): Block => new Block();
  console.log("block " + new Block().v + " " + make().v);
}

for (const n of [1, 2]) {
  class Item {
    n: number;
    constructor(value: number) {
      this.n = value;
    }
  }
  const make = (): Item => new Item(n * 10);
  console.log("loop " + make().n);
}
