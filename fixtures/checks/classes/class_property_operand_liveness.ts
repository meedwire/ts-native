import { console } from "native:console";

function expect(condition: boolean): void { if (!condition) throw new Error("PROPERTY_OPERAND_LIVENESS"); }
function compare(value: number[] | { length: number }, index: number): boolean {
  return index < value.length;
}
function sum(value: Record<string, number>, left: number): number {
  return left + value.length;
}
function indexed(value: number[], left: number, index: number): number {
  return left + value[index];
}
function known(value: number[]): number { return value.length; }
const object = { length: 99, other: 7 };
const array: number[] = [8, 9];
expect(known(array) === 2);
expect(compare(object, 90));
expect(!compare(object, 100));
expect(compare(array, 1));
expect(!compare(array, 2));
expect(sum(object, 7) === 106);
expect(indexed(array, 7, 0) === 15);
expect(indexed(array, 10, 1) === 19);
for (let i = 0; i < 10; i++) expect(sum(object, i) === 99 + i);
console.log("PROPERTY_OPERAND_LIVENESS_PASS");
