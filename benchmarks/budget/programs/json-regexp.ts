import { console } from "native:console";
import { JSON } from "native:json";
interface Order { id: number; name: string; tags: string[]; paid: boolean }
const shape = /^item-(\d+)$/;
let total = 0;
for (let i = 0; i < 20000; i++) {
  const order: Order = { id: i, name: `item-${i}`, tags: ["a", "ç", `${i % 9}`], paid: i % 2 === 0 };
  const back = JSON.parse<Order>(JSON.stringify(order));
  if (shape.test(back.name) && back.paid) total = (total + back.id + back.tags.length) % 1000003;
}
console.log(`${total}`);
