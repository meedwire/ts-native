import { console } from "native:console";
import { setTimeout } from "native:timers";

let order = 0;

setTimeout(() => {
  order = order * 10 + 3;
}, 5);

setTimeout(() => {
  order = order * 10 + 1;
}, 0);

setTimeout(() => {
  order = order * 10 + 2;
}, 0);

setTimeout(() => {
  if (order !== 123) throw new Error("NATIVE_TIMERS_ORDER_MISMATCH");
  console.log("NATIVE_TIMERS_TIMEOUT_ORDER_DONE", order);
}, 10);
