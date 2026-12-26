import { console } from "native:console";

// A function declaration is one object: every reference to it is the same
// value, so it can be compared, found in an array and removed from a listener
// list. Checked against Node.

function top(): void {}
const first = top;
const second = top;
console.log("top " + (first === second) + " " + (top === top));

function outer(): void {
  function inner(): void {}
  const alias = inner;
  console.log("nested " + (alias === inner));
}
outer();

const handlers: (() => void)[] = [top];
console.log("array " + (handlers[0] === top) + " " + handlers.indexOf(top) + " " + handlers.includes(top));

function other(): void {}
const pick = (useTop: boolean): (() => void) => (useTop ? top : other);
console.log("returned " + (pick(true) === top) + " " + (pick(false) === top));
console.log("FUNCTION_IDENTITY_DONE");
