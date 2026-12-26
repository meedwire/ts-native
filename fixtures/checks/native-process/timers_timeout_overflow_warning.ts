// setTimeout/setInterval longer than 2^31-1 ms: 1 ms, with Node's
// TimeoutOverflowWarning through process.emitWarning. Compared with Node.
import { console } from "native:console";
import process from "native:process";
import { setTimeout, setInterval, clearInterval } from "native:timers";
import "native:string";
import { Date } from "native:date";

const lines: string[] = [];
process.on("warning", (warning: Error): void => {
  lines.push("warning " + warning.name + ": " + warning.message);
});
const started = Date.now();
setTimeout((): void => {
  lines.push("timeout fired soon=" + (Date.now() - started < 1000));
  const interval = setInterval((): void => {
    clearInterval(interval);
    lines.push("interval fired");
    setTimeout((): void => {
      let index = 0;
      while (index < lines.length) {
        console.log(lines[index]!);
        index += 1;
      }
    }, 5);
  }, 2 ** 31);
}, 2 ** 40);
lines.push("sync");
