// Class accessors against Node: get/set (instance and static), overriding a getter in a
// subclass, compound assignment and ++ through a setter, and the value of an assignment.
import { console } from "native:console";
class Temperature {
  celsius: number;
  static created = 0;
  constructor(celsius: number) {
    this.celsius = celsius;
    Temperature.created += 1;
  }
  get fahrenheit(): number {
    return this.celsius * 9 / 5 + 32;
  }
  set fahrenheit(value: number) {
    this.celsius = (value - 32) * 5 / 9;
  }
  get label(): string {
    return this.celsius + "C";
  }
  static get count(): number {
    return Temperature.created;
  }
}
class Kelvin extends Temperature {
  get label(): string {
    return (this.celsius + 273) + "K";
  }
}
const t = new Temperature(100);
console.log(t.fahrenheit, t.label);
t.fahrenheit = 32;
console.log(t.celsius, t.fahrenheit);
t.fahrenheit += 18;
console.log(t.celsius);
t.fahrenheit++;
const k = new Kelvin(0);
const temps: Temperature[] = [t, k];
console.log(temps.map((temp) => temp.label).join(" "), Temperature.count);
const assigned = (k.fahrenheit = 212);
console.log(assigned, k.celsius);
console.log("LANGUAGE_CLASS_ACCESSORS_DONE");
