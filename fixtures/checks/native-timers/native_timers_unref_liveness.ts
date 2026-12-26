// timeout.unref(): the timer still fires while something else keeps the
// native:process loop alive, but does not keep it alive itself; ref() restores
// it; an unreffed interval stops with the process. Checked against Node.
import { console } from "native:console";
import { clearInterval, setInterval, setTimeout } from "native:timers";
import process from "native:process";

process.on("exit", (code: number) => console.log("exit " + code));

const never = setTimeout(() => console.log("unreffed long timer must not run"), 100000);
console.log("hasRef before " + never.hasRef());
never.unref();
console.log("hasRef after " + never.hasRef() + " chain " + (never.unref() === never));

const early = setTimeout(() => console.log("unreffed short timer fires while the 30ms one is alive"), 5);
early.unref();

const back = setTimeout(() => console.log("re-reffed timer fires"), 20);
back.unref();
back.ref();
console.log("hasRef re-ref " + back.hasRef());

let ticks = 0;
const interval = setInterval(() => {
  ticks += 1;
  if (ticks === 2) console.log("unreffed interval ticked twice");
}, 4);
interval.unref();

setTimeout(() => {
  console.log("ref'd 30ms timer, ticks>=2 " + (ticks >= 2));
}, 30);
console.log("top level done");
// clearInterval is not called: the unreffed interval ends with the process.
void clearInterval;
