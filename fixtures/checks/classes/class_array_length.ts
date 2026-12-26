import { console } from "native:console";

function expect(condition: boolean): void { if (!condition) throw new Error("CLASS_ARRAY_LENGTH"); }
function expectLength(items: unknown[], expected: number): void { expect(items.length === expected); }
function resize(items: unknown[], size: number): number { return items.length = size; }
class Item { value: number; constructor(value: number) { this.value = value; } }
class Store {
  items: (Item | undefined)[] = [new Item(1), new Item(2), new Item(3)];
  receiverCalls: number = 0;
  valueCalls: number = 0;
  receiver(): (Item | undefined)[] { this.receiverCalls++; return this.items; }
  size(): number { this.valueCalls++; return 2; }
}
const store = new Store();
const alias = store.items;
const first = alias[0];
store.items.length = 2;
expectLength(alias, 2);
store.items["length"] = 1;
expect(store.items["length"] === 1 && alias["length"] === 1);
alias["length"] = 2;
expect(alias[1] === undefined && alias[0] === first);
expect(resize(alias, 12) === 12);
expectLength(store.items, 12);
for (let i = 2; i < 12; i++) expect(alias[i] === undefined);
alias[11] = new Item(99);
resize(alias, 1);
resize(alias, 12);
for (let i = 1; i < 12; i++) expect(alias[i] === undefined);
resize(alias, 0);
expectLength(alias, 0);
resize(alias, 3);
expect(alias[0] === undefined && alias[1] === undefined && alias[2] === undefined);
const assigned = store.receiver().length = store.size();
expect(assigned === 2 && store.receiverCalls === 1 && store.valueCalls === 1);
expectLength(alias, 2);
expect(resize(alias, 2.0) === 2);
function incrementLength(items: number[]): void {
  expect(items.length++ === 2);
  expect(++items.length === 4);
  expectLength(items, 4);
  expect(items[2] === undefined && items[3] === undefined);
  expect(items.length-- === 4);
  expect(--items.length === 2);
  items.length -= 1;
  expectLength(items, 1);
}
incrementLength([7, 8]);
expect(1 / resize(alias, -0) === -Infinity);
expectLength(alias, 0);
function reject(size: number): void {
  const items: number[] = [4, 5, 6];
  let caught = false;
  try { items.length = size; } catch (error) {
    if (error instanceof Error) caught = error.message === "Invalid array length";
  }
  expect(caught);
  expectLength(items, 3);
  expect(items[0] === 4 && items[2] === 6);
}
reject(-1);
reject(-0.1);
reject(1.5);
reject(NaN);
reject(Infinity);
reject(-Infinity);
reject(4294967296);
reject(4294967297);
console.log("CLASS_ARRAY_LENGTH_PASS");
