import "native:string";
import { console } from "native:console";

class OverloadedBox {
  marker = 5;
  value: number;

  constructor(input: number);
  constructor(input: undefined, label: string);
  constructor(input: number | undefined, label?: string) {
    this.value = input === undefined ? (label === undefined ? -1 : label.length) : input;
  }
}

const numeric = new OverloadedBox(7);
const labeled = new OverloadedBox(undefined, "ok");
if (numeric.value !== 7 || labeled.value !== 2 ||
  numeric.marker !== 5 || labeled.marker !== 5) {
  throw new Error("CONSTRUCTOR_OVERLOAD_FAIL");
}
console.log("CONSTRUCTOR_OVERLOAD_PASS");
