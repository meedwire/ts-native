import { console } from "native:console";
import { setTimeout } from "native:timers";
import { Date } from "native:date";

// The timer thread queues fired timers in a ready ring of 64 slots. Here 64
// timers fire while the loop is busy (the ring fills), the loop takes one, and
// its callback stays busy while two more fire: the first of them made the ring
// compact, and the slot written was the length from before (past the
// capacity); the next one grew the ring copying 64 slots and dropped it — one
// callback never ran, silently. Every callback runs. Checked against Node.

function busy(ms: number): void {
  const until = Date.now() + ms;
  while (Date.now() < until) {}
}

let ran = 0;
let late = 0;
for (let i = 0; i < 64; i++) {
  setTimeout((): void => {
    ran += 1;
    if (ran === 1) busy(60);
  }, 1);
}
for (let i = 0; i < 2; i++) {
  setTimeout((): void => { late += 1; }, 30);
}
setTimeout((): void => {
  console.log("first group " + ran + ", second group " + late);
}, 200);
busy(20);
