import "native:string";
import os, { cpus, freemem, loadavg, networkInterfaces, totalmem, uptime } from "native:os";
import process from "native:process";
import { console } from "native:console";

// What the system says of itself: the numbers are of each machine, so what is compared is what they obey.
const up = uptime();
console.log("uptime:", up > process.uptime(), Number.isFinite(up), os.uptime() >= up);

const total = totalmem();
const free = freemem();
console.log("memory:", Number.isInteger(total), total > 64 * 1024 * 1024, free > 0, free < total, os.totalmem() === total);

const loads = loadavg();
console.log("load:", loads.length, loads.every((load) => load >= 0 && load < 10000));

const list = cpus();
console.log("cpus:", list.length > 0, os.cpus().length === list.length);
const first = list[0];
if (first !== undefined) {
  console.log(Object.keys(first).join(), Object.keys(first.times).join());
  console.log(first.model.length > 0, first.model === first.model.trim(), first.speed >= 0);
}
console.log("times:", list.every((cpu) => cpu.times.user >= 0 && cpu.times.idle > 0), list.some((cpu) => cpu.times.user > 0));

const found = networkInterfaces();
let loopbacks = 0;
for (const items of Object.values(found)) {
  for (const item of items) {
    if (item.address !== "127.0.0.1") continue;
    loopbacks += 1;
    console.log("local:", Object.keys(item).join(), item.netmask, item.family, item.mac, item.internal, item.cidr);
  }
}
console.log("one local:", loopbacks);
const all = Object.values(found).flat();
console.log("kinds:", all.every((item) => (item.family === "IPv6") === (item.scopeid !== undefined) && item.mac.length === 17));
