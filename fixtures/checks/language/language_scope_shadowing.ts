// A binding in scope shadows a function declaration of the same name, in calls
// as in reads (local, parameter, captured, block), and a block's declarations
// end with the block, in O2 too (a bare block lowers to `if (true)`, which O2
// folds). The last case is how it showed up: a user `function test` took over
// the `test` local inside native:assert's runtime. Compared with Node.
import { console } from "native:console";
import assert from "native:assert";

function test(label: string): string {
  return "global " + label;
}

function local(): string {
  const test = (label: string): string => "local " + label;
  return test("a") + " | " + test.call(undefined, "b") + " | " + test.apply(undefined, ["c"]);
}

function parameter(test: (label: string) => string): string {
  return test("d") + " | " + test.call(undefined, "e");
}

function captured(): () => string {
  const test = (label: string): string => "captured " + label;
  return (): string => test("f");
}

function block(): string {
  let inside = "";
  {
    const test = (label: string): string => "block " + label;
    inside = test("g");
  }
  return inside + " | " + test("h");
}

const name = "outer";
function blockRead(): string {
  let inside = "";
  {
    const name = "inner";
    inside = name;
  }
  if (true) {
    const name = "if-true";
    inside = inside + " " + name;
  }
  return inside + " " + name;
}

// The shadowing value's type, not the declaration's, decides `+` and `<`.
function textOf(): string {
  return "text";
}
function countOf(): number {
  return 40;
}
function typedShadows(): string {
  const textOf = (): number => 2;
  const countOf = (): string => "x";
  return String(textOf() + 1) + " " + (countOf() + 1) + " " + String(textOf() < 1) + " " + textOf.call(undefined) + countOf.call(undefined);
}

function nestedBlocks(): string {
  const level = 1;
  let seen = "";
  {
    const level = 2;
    {
      const level = 3;
      seen = seen + level;
    }
    seen = seen + level;
  }
  return seen + level;
}

console.log(local());
console.log(parameter((label: string): string => "param " + label));
console.log(captured()());
console.log(block());
console.log(blockRead());
console.log(nestedBlocks());
console.log(typedShadows() + " " + textOf() + countOf());
console.log(test("i"));

let matched = "matched";
try {
  assert.match("Connection: close", /^Connection: close$/m);
} catch (error) {
  matched = "threw " + String(error);
}
console.log(matched);
