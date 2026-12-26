// Calling something that is not a function at run time throws a TypeError the
// program can catch; execution never continues past the failed call as if it
// had returned undefined. One case per way of reaching the call: a missing
// array element, an absent optional field, an optional class field and
// an undefined or missing array slot. Compared with Node.
import { console } from "native:console";
import "native:string";

interface Handlers {
  onDone?: () => string;
}

function attempt(label: string, run: () => string): void {
  let after = "not reached";
  try {
    const result = run();
    console.log(label + " returned " + result);
    after = "no throw";
  } catch (e) {
    const name = e instanceof Error ? e.name : "?";
    console.log(label + " threw " + name + " " + (e instanceof TypeError));
    after = "catch";
  }
  console.log(label + " after " + after);
}

const parts: string[] = ["a"];
attempt("array element", () => parts[2]!.replace("a", "b"));

const handlers: Handlers = {};
attempt("optional field", () => handlers.onDone!());

class Box {
  callback?: () => string;
}
attempt("class field", () => new Box().callback!());

const slots: Array<(() => string) | undefined> = [undefined];
attempt("undefined slot", () => slots[0]!());
attempt("missing slot", () => slots[3]!());

console.log("flow continues");
