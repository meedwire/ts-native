import { console } from "native:console";
import { clearInterval, setInterval, setTimeout } from "native:timers";

let count = 0;
const timer = setInterval(() => {
  count += 1;
  if (count === 3) {
    clearInterval(timer);
    setTimeout(() => {
      if (count !== 3) throw new Error("NATIVE_TIMERS_INTERVAL_CLEAR_MISMATCH");
      console.log("NATIVE_TIMERS_INTERVAL_CLEAR_DONE", count);
    }, 1);
  }
}, 1);
