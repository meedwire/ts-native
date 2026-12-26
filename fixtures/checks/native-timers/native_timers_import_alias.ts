import { console } from "native:console";
import {
  clearInterval as stopEvery,
  clearTimeout as stopLater,
  setInterval as every,
  setTimeout as later,
} from "native:timers";

let count = 0;
const cancelled = later(() => {
  count = 99;
}, 0);
stopLater(cancelled);

const interval = every(() => {
  count += 1;
  if (count === 2) {
    stopEvery(interval);
    later(() => {
      if (count !== 2) throw new Error("NATIVE_TIMERS_ALIAS_MISMATCH");
      console.log("NATIVE_TIMERS_IMPORT_ALIAS_DONE", count);
    }, 1);
  }
}, 1);
