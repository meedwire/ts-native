import process from "native:process";
import { console } from "native:console";

// ppid, cpuUsage and resourceUsage: the numbers are of each run, so what is compared is what they obey.
console.log("ppid:", process.ppid > 0, process.ppid !== process.pid, process.kill(process.ppid, 0));

const before = process.cpuUsage();
let sum = 0;
for (let step = 0; step < 30000000; step += 1) sum = (sum + step) % 1000003;
const after = process.cpuUsage();
const spent = process.cpuUsage(before);
console.log("sum:", sum);
console.log("cpu:", Object.keys(after).join(), after.user > before.user, after.system >= before.system);
console.log("since:", spent.user > 0, spent.user >= after.user - before.user, spent.user < after.user + 1000000);
console.log("whole:", Number.isInteger(after.user), Number.isInteger(after.system));

for (const previous of [{ user: -1, system: 0 }, { user: 0, system: Infinity }]) {
  try {
    process.cpuUsage(previous);
  } catch (error) {
    if (error instanceof RangeError) console.log(error.name, error.message);
  }
}

const usage = process.resourceUsage();
console.log("usage:", Object.keys(usage).join());
console.log("times:", usage.userCPUTime >= after.user, usage.systemCPUTime >= after.system);
// Kilobytes: a program holds more than 500 KB and less than 4 GB.
console.log("size:", usage.maxRSS > 500, usage.maxRSS < 4194304, usage.minorPageFault > 0);
