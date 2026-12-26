import { console } from "native:console";
const list: number[] = [];
for (let i = 0; i < 200000; i++) list.push((i * 7919) % 100003);
let total = 0;
for (let round = 0; round < 10; round++) {
  const even = list.filter((value) => value % 2 === 0).map((value) => value + round);
  total += even.reduce((sum, value) => sum + value, 0) % 1000003;
  for (const value of even) total = (total + value) % 1000003;
}
const sorted = list.slice().sort((a, b) => a - b);
console.log(`${total} ${sorted[0]} ${sorted[100000]}`);
