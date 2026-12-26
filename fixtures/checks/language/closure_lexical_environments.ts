import { console } from "native:console";

// Closures capture JavaScript's lexical environments: each `let`/`const` binding
// lives in the scope that declares it, a loop body or `for (let ...)` header
// gets a fresh binding per iteration, and a closure reaches bindings any number
// of functions out. Checked line by line against Node.

function joinCalls(fns: (() => string)[]): string {
  let out = "";
  for (const fn of fns) out += fn();
  return out;
}

function forLet(): string {
  const fns: (() => string)[] = [];
  for (let i = 0; i < 3; i++) fns.push((): string => "" + i);
  return joinCalls(fns);
}
console.log("for let " + forLet());

function forLetMutatedInBody(): string {
  const fns: (() => string)[] = [];
  for (let i = 0; i < 6; i++) {
    fns.push((): string => "" + i);
    i++;
  }
  return joinCalls(fns);
}
console.log("for let mutated " + forLetMutatedInBody());

function forLetInitClosure(): string {
  let first: () => string = (): string => "";
  for (let i = 0, f = (): string => "" + i; i < 2; i++) first = f;
  return first();
}
console.log("for let init closure " + forLetInitClosure());

function forOf(): string {
  const fns: (() => string)[] = [];
  for (const word of ["a", "b", "c"]) fns.push((): string => word);
  return joinCalls(fns);
}
console.log("for of " + forOf());

function whileBlock(): string {
  const fns: (() => string)[] = [];
  let k = 0;
  while (k < 3) {
    const doubled = k * 2;
    fns.push((): string => "" + doubled);
    k++;
  }
  return joinCalls(fns);
}
console.log("block const " + whileBlock());

function threeLevels(): number {
  const x = 1;
  const middle = (): (() => number) => {
    let y = 2;
    const inner = (): number => x + y;
    y++;
    return inner;
  };
  return middle()();
}
console.log("three levels " + threeLevels());

function fourLevels(): string {
  let body = "";
  const level1 = (): void => {
    const tag = "L1";
    const level2 = (): void => {
      const level3 = (chunk: string): void => {
        body += tag + ":" + chunk + ";";
      };
      level3("a");
      level3("b");
    };
    level2();
  };
  level1();
  return body;
}
console.log("four levels " + fourLevels());

function classCapture(): number {
  const base = 40;
  class Adder {
    add(n: number): number {
      return base + n;
    }
  }
  return new Adder().add(2);
}
console.log("class capture " + classCapture());

class Greeter {
  name = "ts";
  greetLater(): () => string {
    const suffix = "!";
    const bump = (): string => suffix;
    return (): string => "hi " + this.name + bump();
  }
}
console.log("class this in nested arrow " + new Greeter().greetLater()());

function shadowing(): string {
  const value = "outer";
  const readOuter = (): string => value;
  const inner = (): string => {
    const value = "inner";
    const readInner = (): string => value;
    return readInner() + "/" + readOuter();
  };
  return inner();
}
console.log("shadowing " + shadowing());

function catchCapture(): string {
  let reader: () => string = (): string => "none";
  try {
    throw new Error("caught");
  } catch (error) {
    reader = (): string => (error instanceof Error ? error.message : "?");
  }
  return reader();
}
console.log("catch " + catchCapture());

function switchCapture(kind: number): string {
  switch (kind) {
    case 1: {
      const label = "one";
      const read = (): string => label;
      return read();
    }
    default: {
      const label = "other";
      const read = (): string => label;
      return read();
    }
  }
}
console.log("switch " + switchCapture(1) + " " + switchCapture(2));

function siblings(): string {
  let count = 0;
  const increment = (): void => {
    count++;
  };
  const read = (): number => count;
  increment();
  increment();
  return "" + read() + count;
}
console.log("siblings " + siblings());

function recursion(): number {
  const factorial = (n: number): number => (n <= 1 ? 1 : n * factorial(n - 1));
  return factorial(5);
}
console.log("recursion " + recursion());

function defaults(): string {
  const prefix = "p";
  const make = (value: string = prefix + "-default"): string => value;
  return make() + " " + make("given");
}
console.log("default param " + defaults());

function capturedParam(start: number): number {
  const add = (n: number): void => {
    start += n;
  };
  add(2);
  add(3);
  return start;
}
console.log("captured param " + capturedParam(10));

const topFns: (() => string)[] = [];
for (let j = 0; j < 3; j++) topFns.push((): string => "" + j * 10);
console.log("top level for let " + joinCalls(topFns));

let topCount = 0;
const topCounter = (): number => {
  topCount++;
  return topCount;
};
topCounter();
console.log("top level global " + topCounter() + " " + topCount);
console.log("CLOSURE_LEXICAL_ENVIRONMENTS_DONE");
