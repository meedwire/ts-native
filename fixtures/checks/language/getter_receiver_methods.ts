// A method called right on a getter's value (`box.upper.slice(0, 2)`,
// `box.when.getTime()`): the getter read lowers to a call, and the passes that
// match IR members with the source by position must still see the string /
// native Date receiver. Checked against Node.
import { console } from "native:console";
import { Date } from "native:date";
import "native:string";

class Box {
  text: string;
  ms: number;
  constructor(text: string, ms: number) {
    this.text = text;
    this.ms = ms;
  }
  get upper(): string { return this.text.toUpperCase() + "!"; }
  get when(): Date { return new Date(this.ms); }
  get self(): Box { return this; }
}

const box = new Box("hello", 1662241237000);
console.log(box.upper.slice(0, 3), box.upper.length, box.upper.indexOf("L"), box.upper.toLowerCase());
console.log(box.when.getTime(), box.when.getUTCFullYear(), box.when.toISOString());
console.log(box.self.upper.slice(1), box.self.when.getUTCMonth());
const upper = box.upper;
console.log(upper.slice(0, 3) === box.upper.slice(0, 3));
