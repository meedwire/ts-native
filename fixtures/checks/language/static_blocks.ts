import "native:string";
import { console } from "native:console";

const log: string[] = [];
const note = (text: string): string => {
  log.push(text);
  return text;
};
const flush = (): void => {
  console.log(log.join(" "));
  log.length = 0;
};

// The blocks and the static fields run in the order they are written, after the static methods exist.
class Ordered {
  static second: string;
  static first = note("first");
  static {
    note(`block1:${this.first}:${Ordered.first}`);
    this.second = "from block";
  }
  static third = note(`third:${Ordered.helper()}`);
  static {
    note(`block2:${this.third}:${this.second}`);
  }
  static {}
  static helper(): string {
    return "helper";
  }
  own = note("own");
}
note("after class");
flush();
new Ordered();
flush();

// Locals of its own, `return`-less control flow, closures that stay, and private names.
class Table {
  static #cells: number[] = [];
  static squares: readonly number[];
  static later: () => number;
  static {
    const size = 5;
    let total = 0;
    for (let at = 0; at < size; at++) {
      if (at === 1) continue;
      Table.#cells.push(at * at);
      total += at;
    }
    this.squares = Table.#cells;
    this.later = () => total + size;
  }
  static {
    const size = "another size";
    note(size);
  }
}
console.log(Table.squares.join(), Table.later());
flush();

// `super` and the statics of the class above.
class Base {
  static made = 1;
  static label(): string {
    return "Base";
  }
}
class Derived extends Base {
  static {
    this.made = super.made + 1;
    note(`${super.label()} ${Derived.label()} ${this.made} ${Base.made}`);
  }
  static label(): string {
    return "Derived";
  }
}
flush();
console.log(Derived.made, Base.made);

// The class by its own name, before the variable has it: an instance of it, a static method that reads it, another class around.
class Color {
  static readonly red = new Color("red");
  static readonly all = [Color.red, new Color("blue")];
  static readonly first = Color.pick(0);
  static {
    note(`${Color.all.length} ${Color.first} ${Color.red instanceof Color}`);
  }
  static pick(at: number): string {
    return Color.all[at]?.name ?? "none";
  }
  constructor(readonly name: string) {}
}
flush();
console.log(Color.pick(1), Color.pick(2));

// An exception: caught in the block, and one that leaves it.
class Careful {
  static state = "new";
  static {
    try {
      throw new Error("inside");
    } catch (error) {
      this.state = error instanceof Error ? error.message : "?";
    } finally {
      this.state += " done";
    }
  }
}
console.log(Careful.state);
function broken(): string {
  try {
    class Broken {
      static before = note("before");
      static {
        if (Broken.before.length > 0) throw new TypeError("no class");
      }
      static after = note("after");
    }
    return Broken.after;
  } catch (error) {
    return error instanceof Error ? `${error.name} ${error.message}` : "?";
  }
}
console.log(broken());
flush();

// A class made inside a function: the block sees the variables around it, and runs for each class made.
function classOf(start: number): () => number {
  let count = start;
  class Local {
    static value = 0;
    static from = start;
    static next = Local.from + 1;
    static {
      count += 10;
      this.value = count;
    }
  }
  return () => Local.value + count + Local.next * 100;
}
console.log(classOf(1)(), classOf(5)());

// Access to a private field given to a function outside of the class.
let readSecret: (box: Box) => string;
class Box {
  #secret: string;
  constructor(secret: string) {
    this.#secret = secret;
  }
  static {
    readSecret = (box) => box.#secret;
  }
}
console.log(readSecret(new Box("hidden")));

// With the collector running in the middle of the block.
class Heavy {
  static kept: { id: number; text: string }[] = [];
  static size = 0;
  static {
    for (let index = 0; index < 60000; index++) {
      const item = { id: index, text: `item ${index}` };
      if (index % 1000 === 0) this.kept.push(item);
      this.size += item.text.length;
    }
  }
}
console.log(Heavy.size, Heavy.kept.length, Heavy.kept[59]?.text);

// Inside an async function, around an `await`.
async function later(): Promise<string> {
  const before = await Promise.resolve("before");
  class Made {
    static text = "";
    static {
      this.text = `${before} static`;
    }
  }
  await Promise.resolve();
  return Made.text;
}
later().then((text) => console.log(text));
