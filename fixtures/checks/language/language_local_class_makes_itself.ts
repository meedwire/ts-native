// A class declared inside a function, a block or a loop that makes itself, from its methods, from a closure in one of them
// and from a class that extends it. Compared with Bun.
import { console } from "native:console";

function generic(): void {
  class Box<T> {
    constructor(readonly value: T) {}
    map<U>(change: (value: T) => U): Box<U> { return new Box(change(this.value)); }
  }
  console.log("generic " + new Box(2).map((n) => `n${n}`).value);
}
generic();

function extended(): void {
  class Item {
    static made = 0;
    next: Item | null = null;
    constructor(readonly n: number) { Item.made++; }
    more(): Item { this.next = new Item(this.n + 1); return this.next; }
  }
  class Leaf extends Item {
    twice(): Item { return new Leaf(this.n * 2).more(); }
  }
  const last = new Item(1).more().more();
  console.log(`extended ${last.n} ${Item.made} ${new Leaf(4).twice().n} ${new Leaf(1).twice() instanceof Leaf}`);
}
extended();
extended();

for (let i = 0; i < 2; i++) {
  class Step {
    constructor(readonly n: number) {}
    next(): Step { const make = (): Step => new Step(this.n + i); return make(); }
  }
  console.log(`loop ${new Step(5).next().next().n}`);
}

function expression(): void {
  const Pair = class { constructor(readonly a: number) {} swap(): number { return this.a * 3; } };
  const make = (n: number): number => new Pair(n).swap();
  console.log(`expression ${make(4)}`);
}
expression();
