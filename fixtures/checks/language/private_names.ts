import "native:string";
import { console } from "native:console";
import { Counter } from "./private_names_modules/counter.ts";

// A class that extends another with the same private names: each one has its own.
class Twice extends Counter {
  #count = 100;
  #name = "twice";
  open = 1;

  #step(by: number): number {
    return (this.#count += by * 2);
  }

  addBoth(by: number): string {
    this.add(by);
    return `${this.#step(by)} ${this.#name} ${this.describe()}`;
  }

  static mine(value: object): boolean {
    return #count in value;
  }
}

class Thrice extends Twice {
  #count = [3, 3, 3];
  sum(): number {
    let total = 0;
    for (const one of this.#count) total += one;
    return total;
  }
}

const base = new Counter("base");
const twice = new Twice("inner");
const thrice = new Thrice("deep");
console.log(base.add(2).add(3).describe());
console.log(twice.addBoth(5));
console.log(twice.addBoth(1));
console.log(thrice.addBoth(4), thrice.sum());
base.rename("renamed");
console.log(base.describe(), twice.describe());
console.log(Counter.made());
console.log(base.same(base), base.same(twice), twice.same(new Counter("inner").add(6)));

// The brand test.
console.log(Counter.has(base), Counter.has(twice), Counter.has({ count: 1 }), Counter.has([1]));
console.log(Twice.mine(base), Twice.mine(twice), Twice.mine(thrice));

// No list of keys shows them.
console.log(Object.keys(base).length, Object.keys(twice).join(), Object.values(twice).join(), Object.entries(thrice).join());
const spread = { ...twice, more: 2 };
console.log(Object.keys(spread).join(), spread.open, spread.more, Counter.has(spread));
const seen: string[] = [];
for (const key in twice) seen.push(key);
console.log(seen.join(), Object.hasOwn(twice, "#count"), "#count" in twice, "open" in twice);
const { open, ...others } = twice;
console.log(open, Object.keys(others).length);

// Every way of writing one.
class Writes {
  #n = 1;
  #text: string | undefined;
  #list: number[] = [];
  #pair = { a: 1, b: 2 };
  #late: (() => number) | null = null;
  static #shared = 10;
  static #twiceShared(): number {
    return Writes.#shared * 2;
  }
  static get #half(): number {
    return Writes.#shared / 2;
  }

  run(): string {
    const before = this.#n++;
    ++this.#n;
    this.#n *= 5;
    this.#n -= 1;
    this.#text ??= "first";
    this.#text ??= "second";
    this.#text += "!";
    this.#list.push(this.#n, before);
    [this.#pair.a, this.#n] = [this.#n, this.#pair.b];
    ({ a: this.#pair.b } = { a: 77 });
    this.#late = () => this.#n + 1;
    const { a, b } = this.#pair;
    return [before, this.#n, this.#text, this.#list.join("/"), a, b, this.#late?.(), this.#pair?.a].join(" ");
  }

  static shared(): string {
    Writes.#shared++;
    Writes.#shared += 0.5;
    return [Writes.#shared, Writes.#twiceShared(), Writes.#half].join(" ");
  }
}
console.log(new Writes().run());
console.log(Writes.shared(), Writes.shared());
console.log(Object.keys(Writes).some((key) => key.includes("#")));
// `this` of a static method, in a class that no other extends.
class Single {
  static #only: Single | null = null;
  #id = 7;
  static get(): Single {
    return (this.#only ??= new this());
  }
  static is(value: object): boolean {
    return #only in value;
  }
  id(): number {
    return this.#id;
  }
}
console.log(Single.get() === Single.get(), Single.get().id(), Single.is(Single), Single.is(Single.get()));

// A class inside of a class, and a closure: the name is the one of the innermost class that has it.
class Outer {
  #value = "outer";
  #only = "only outer";
  make(): string {
    const outer = this;
    class Inner {
      #value = "inner";
      read(): string {
        return `${this.#value} ${outer.#only}`;
      }
    }
    const later = (): string => this.#value;
    return `${new Inner().read()} ${later()}`;
  }
}
console.log(new Outer().make());

// The same class made more than once has one name, as its instances have one shape.
function numbered(start: number): { next(): number } {
  return new (class {
    #at: number;
    constructor() {
      this.#at = start;
    }
    next(): number {
      return this.#at++;
    }
  })();
}
const from5 = numbered(5), from9 = numbered(9);
from5.next();
console.log(from5.next(), from9.next(), from5.next());

// Generic, with the collector running between the writes.
class Stack<T> {
  #items: T[] = [];
  #size = 0;
  push(item: T): void {
    this.#items[this.#size++] = item;
  }
  pop(): T | undefined {
    if (this.#size === 0) return undefined;
    return this.#items[--this.#size];
  }
  get size(): number {
    return this.#size;
  }
}
const stack = new Stack<{ id: number; text: string }>();
let kept = 0;
for (let index = 0; index < 60000; index++) {
  stack.push({ id: index, text: `item ${index}` });
  if (index % 3 === 0) kept += stack.pop()?.text.length ?? 0;
}
console.log(stack.size, kept, stack.pop()?.text);

// An exception through a private method, and what is left after it.
class Guarded {
  #state = "new";
  #fail(reason: string): never {
    this.#state = "failed";
    throw new Error(`${reason} ${this.#state}`);
  }
  run(reason: string): string {
    try {
      this.#state = "running";
      this.#fail(reason);
    } catch (error) {
      return `${error instanceof Error ? error.message : ""}, ${this.#state}`;
    } finally {
      this.#state = "done";
    }
  }
  get state(): string {
    return this.#state;
  }
}
const guarded = new Guarded();
console.log(guarded.run("because"), guarded.state);

// Across an `await`.
class Loader {
  #loaded: string[] = [];
  #busy = false;
  async #one(name: string): Promise<string> {
    await Promise.resolve();
    this.#loaded.push(name);
    return name.toUpperCase();
  }
  async all(names: readonly string[]): Promise<string> {
    this.#busy = true;
    let text = "";
    try {
      for (const name of names) text += await this.#one(name);
    } finally {
      this.#busy = false;
    }
    return `${text} ${this.#loaded.length} ${this.#busy}`;
  }
}
new Loader().all(["a", "b", "c"]).then((text) => console.log(text));
