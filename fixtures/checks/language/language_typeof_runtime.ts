// typeof of a variable is read at run time: the type of its last assignment
// in program order is not the one that ran after a branch, in a loop, or when
// another function stored the value. Compared with Node.
import { console } from "native:console";
import { setTimeout } from "native:timers";
function branch(flag: boolean): string {
  let x: (() => void) | undefined;
  if (flag) x = (): void => {};
  return typeof x;
}
function loop(n: number): string {
  let y: number | string = 1;
  let seen = "";
  for (let i = 0; i < n; i++) {
    seen = seen + typeof y + ",";
    y = "s";
  }
  return seen;
}
let g: number | string = 1;
function setG(): void { g = "text"; }
function readG(): string { return typeof g; }
setG();
console.log(branch(true) + " " + branch(false) + " | " + loop(3) + " | " + readG());

let later: () => void | undefined;
let plain: number;
function reader(): void {
  console.log("reader " + typeof later + " " + String(plain));
  later();
}
setTimeout((): void => { reader(); }, 5);
setTimeout((): void => {
  plain = 7;
  later = (): void => { console.log("called"); };
}, 1);
