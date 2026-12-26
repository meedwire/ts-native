import { console } from "native:console";

class Item {
  value: number;
  constructor(value: number) { this.value = value; }
}
class Store {
  items: Item[] = [];
  drop(): void {
    for (let i = this.items.length - 1; i >= 0; i--) this.items.splice(i, 1);
  }
  removeTail(): Item[] { return this.items.splice(2); }
}
function removeFirst(items: Item[]): Item[] { return items.splice(0, 1); }
function expect(condition: boolean): void { if (!condition) throw new Error("CLASS_ARRAY_SPLICE"); }

const store = new Store();
for (let i = 0; i < 9; i++) store.items.push(new Item(i));
const first = removeFirst(store.items);
expect(first.length === 1 && first[0].value === 0 && store.items.length === 8);
const alias = store.items;
const middle = alias.splice(2, 2);
expect(middle.length === 2 && middle[0].value === 3 && middle[1].value === 4);
expect(alias.length === 6 && alias[2].value === 5 && alias[5].value === 8);
const tail = store.removeTail();
expect(tail.length === 4 && tail[0].value === 5 && tail[3].value === 8);
expect(store.items.length === 2 && store.items[0].value === 1 && store.items[1].value === 2);
const none = alias.splice(100, 3);
expect(none.length === 0 && alias.length === 2);
store.drop();
expect(store.items.length === 0 && alias.length === 0);
const empty = alias.splice(0);
expect(empty.length === 0);
const numbers: number[] = [0, 1, 2, 3];
const zeroArguments = numbers.splice();
expect(zeroArguments.length === 0 && numbers.length === 4);
expect(numbers.splice(-2, 1)[0] === 2 && numbers.length === 3 && numbers[2] === 3);
expect(numbers.splice(-100, -1).length === 0 && numbers.length === 3);
expect(numbers.splice(1, undefined).length === 0 && numbers.length === 3);
const inserted = numbers.splice(1, 0, 7, 8, 9, 10, 11);
expect(inserted.length === 0 && numbers.length === 8 && numbers[1] === 7 && numbers[5] === 11 && numbers[6] === 1);
const replaced = numbers.splice(1, 5, 20, 21);
expect(replaced.length === 5 && replaced[0] === 7 && replaced[4] === 11);
expect(numbers.length === 5 && numbers[1] === 20 && numbers[2] === 21 && numbers[4] === 3);
expect(numbers.splice(100, 2, 30)[0] === undefined && numbers[5] === 30);
expect(numbers.splice(1.9, 1.8)[0] === 20 && numbers[1] === 21);
expect(numbers.splice(-1.9, 1)[0] === 30);
expect(numbers.splice(NaN, NaN).length === 0);
expect(numbers.splice(Infinity, 1).length === 0);
expect(numbers.splice(-Infinity, Infinity).length === 4 && numbers.length === 0);

class Probe {
  items: Item[] = [new Item(1), new Item(2), new Item(3)];
  receiverCalls: number = 0;
  startCalls: number = 0;
  countCalls: number = 0;
  itemCalls: number = 0;
  receiver(): Item[] { this.receiverCalls++; return this.items; }
  start(): number { this.startCalls++; return 1; }
  count(): number { this.countCalls++; return 1; }
  item(value: number): Item { this.itemCalls++; return new Item(value); }
}
const probe = new Probe();
const reference = probe.items[1];
const once = probe.receiver().splice(probe.start(), probe.count(), probe.item(10), probe.item(11));
expect(probe.receiverCalls === 1 && probe.startCalls === 1 && probe.countCalls === 1 && probe.itemCalls === 2);
expect(once[0] === reference && once[0].value === 2 && probe.items[1].value === 10 && probe.items[3].value === 3);
const own = { splice: (start: number, count: number): number => start + count };
expect(own.splice(4, 2) === 6);
function shadowArray(): void {
  class Array { splice(start: number, count: number): number { return start + count; } }
  const own = new Array();
  expect(own.splice(8, 2) === 10);
}
shadowArray();
console.log("CLASS_ARRAY_SPLICE_PASS");
