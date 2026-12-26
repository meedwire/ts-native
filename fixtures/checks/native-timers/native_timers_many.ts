// A timer costs what it is while it lives and nothing after: many at once, many cancelled, many re-armed, in little memory and in order.
import { console } from "native:console";
import { clearInterval, clearTimeout, setInterval, setTimeout } from "native:timers";
import process from "native:process";

const before = process.memoryUsage().rss;
let ran = 0;
// Cancelled ones, a long way from their time: 24 days each.
for (let round = 0; round < 40; round += 1) {
  const held = [];
  for (let i = 0; i < 1000; i += 1) held.push(setInterval(() => { ran += 1; }, 2147483647));
  // In another order than they were made.
  for (let i = 0; i < 1000; i += 1) clearInterval(held[(i * 7) % 1000]!);
}
console.log("cancelled ones ran " + ran);
console.log("memory " + (process.memoryUsage().rss - before < 64 * 1024 * 1024 ? "small" : "large"));

// Alive at once, and each runs once in order of time and of birth.
const order: number[] = [];
for (let i = 0; i < 3000; i += 1) setTimeout(() => { order.push(i); }, 10 + (i % 3) * 60);
// Every other one of these goes away: what is left is still found.
const pairs = [];
for (let i = 0; i < 2000; i += 1) pairs.push(setTimeout(() => { ran += 1; }, 50));
for (let i = 0; i < 2000; i += 2) clearTimeout(pairs[i]!);

// One put off again and again leaves nothing behind.
const late = setTimeout(() => console.log("put off, runs once"), 200);
for (let i = 0; i < 20000; i += 1) late.refresh();

const done = setTimeout(() => {}, 0);
setTimeout(() => {
  // It ended: it holds nothing, so letting go of it lets go of nothing else.
  done.unref();
  setTimeout(() => console.log("still waited for"), 5);
}, 300);

process.on("exit", () => {
  let sorted = order.length === 3000;
  for (let i = 1; i < order.length; i += 1) {
    const a = order[i - 1]!, b = order[i]!;
    if (a % 3 > b % 3 || (a % 3 === b % 3 && a > b)) sorted = false;
  }
  console.log("in order " + sorted + ", the rest " + ran);
});
