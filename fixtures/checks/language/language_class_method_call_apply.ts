// A class method used as a value and called with fn.call(t, ...) / fn.apply(t,
// [...]) runs with that `this` (it was not bound: the body read garbage).
import { console } from "native:console";

class Money {
  cents: number;
  constructor(cents: number) {
    this.cents = cents;
  }
  show(prefix: string): string {
    return prefix + this.cents;
  }
}

const money = new Money(1250);
const other = new Money(7);
const show = money.show;
console.log(show.call(other, "$") + " " + show.call(money, "R$") + " " + show.apply(other, ["€"]) + " " + money.show("#"));
const methods = [money.show, other.show];
console.log(methods[1]!.call(money, ">"));
console.log("LANGUAGE_CLASS_METHOD_CALL_APPLY_DONE");
