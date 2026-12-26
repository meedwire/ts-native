// native:process: getuid/getgid, hrtime (the [seconds, nanoseconds] tuple and
// the difference form) and memoryUsage().rss. Only relations are printed (no
// uid, clock or rss value), so the output is the same in Node. Compared with Node.
import process from "native:process";
import { console } from "native:console";
import "native:string";

const uid = process.getuid();
const gid = process.getgid();
console.log("uid " + typeof uid + " " + (uid >= 0 && Math.floor(uid) === uid));
console.log("gid " + typeof gid + " " + (gid >= 0 && Math.floor(gid) === gid));

const a = process.hrtime();
console.log("tuple " + a.length + " " + typeof a[0] + " " + typeof a[1]);
console.log("whole parts " + (Math.floor(a[0]) === a[0] && Math.floor(a[1]) === a[1]));
console.log("nanoseconds in range " + (a[1] >= 0 && a[1] < 1000000000));
const b = process.hrtime();
console.log("monotonic " + ((b[0] - a[0]) * 1e9 + (b[1] - a[1]) >= 0));

let spins = 0;
let d = process.hrtime(a);
while (d[0] * 1e3 + d[1] / 1e6 < 5) {
  spins += 1;
  d = process.hrtime(a);
}
console.log("diff waited 5ms " + (d[0] * 1e3 + d[1] / 1e6 >= 5) + " " + (spins >= 0));
console.log("diff nanoseconds in range " + (d[0] >= 0 && d[1] >= 0 && d[1] < 1000000000));
const zero = process.hrtime([0, 0]);
console.log("diff from zero is the clock " + (zero[0] >= a[0] && zero[1] >= 0 && zero[1] < 1000000000));
const borrowed = process.hrtime([a[0], 999999999]);
console.log("borrow keeps nanoseconds in range " + (borrowed[1] >= 0 && borrowed[1] < 1000000000));

const usage = process.memoryUsage();
console.log("rss " + typeof usage.rss + " " + (usage.rss > 0) + " " + (usage.rss < 1e12) + " " + (Math.floor(usage.rss) === usage.rss));
