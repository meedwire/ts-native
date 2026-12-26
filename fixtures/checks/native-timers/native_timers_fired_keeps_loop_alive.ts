// A timer that already fired but whose callback has not run yet keeps the
// event loop alive: a chain of setTimeout(0) scheduled from nextTick and from
// setImmediate must run to the end. The timer thread fires them concurrently
// with the loop, so the count must not depend on that timing.
import { console } from "native:console";
import process from "native:process";
import { setImmediate, setTimeout } from "native:timers";

const ROUNDS = 3000;
let fired = 0;

function step(): void {
  fired += 1;
  if (fired >= ROUNDS) {
    console.log("fired " + fired);
    return;
  }
  if (fired % 2 === 0) {
    process.nextTick((): void => {
      setTimeout(step, 0);
    });
  } else {
    setImmediate((): void => {
      setTimeout(step, 0);
    });
  }
}

setTimeout(step, 0);
process.on("exit", (): void => {
  console.log("exit fired=" + fired);
});
