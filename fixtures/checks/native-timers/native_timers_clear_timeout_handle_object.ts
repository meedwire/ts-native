import { console } from "native:console";
import { clearTimeout, setTimeout } from "native:timers";

let fired = 0;
const timer = setTimeout(() => {
  fired = 1;
}, 0);

clearTimeout(timer);
clearTimeout(timer);
clearTimeout(timer.valueOf());
clearTimeout(999999);

setTimeout(() => {
  if (fired !== 0) throw new Error("NATIVE_TIMERS_CLEAR_TIMEOUT_FIRED");
  console.log("NATIVE_TIMERS_CLEAR_TIMEOUT_DONE", fired);
}, 2);
