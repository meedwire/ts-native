import { console } from "native:console";

class Counter {
  value: number;
  constructor(value: number) { this.value = value; }
  postIncrement(): number { return this.value++; }
  preIncrement(): number { return ++this.value; }
  postDecrement(): number { return this.value--; }
  preDecrement(): number { return --this.value; }
}

class Holder {
  child: Counter;
  constructor() { this.child = new Counter(10); }
}

function assertEqual(actual: number, expected: number, message: string): void {
  if (actual !== expected) throw new Error(message);
}

function assertNaN(actual: number, message: string): void {
  if (actual === actual) throw new Error(message);
}

const holder = new Holder();
assertEqual(holder.child.postIncrement(), 10, "post increment result");
assertEqual(holder.child.value, 11, "post increment field");
assertEqual(holder.child.preIncrement(), 12, "pre increment result");
assertEqual(holder.child.value, 12, "pre increment field");
assertEqual(holder.child.postDecrement(), 12, "post decrement result");
assertEqual(holder.child.value, 11, "post decrement field");
assertEqual(holder.child.preDecrement(), 10, "pre decrement result");
assertEqual(holder.child.value, 10, "pre decrement field");

let receiverCalls = 0;
function receiver(): Holder { receiverCalls++; return holder; }
const oldValue = receiver().child.value++;
const newValue = ++receiver().child.value;
const oldDecrement = receiver().child.value--;
const newDecrement = --receiver().child.value;
assertEqual(oldValue, 10, "nested post increment result");
assertEqual(newValue, 12, "nested pre increment result");
assertEqual(oldDecrement, 12, "nested post decrement result");
assertEqual(newDecrement, 10, "nested pre decrement result");
assertEqual(receiverCalls, 4, "receiver evaluated more than once");
assertEqual(holder.child.value, 10, "nested update field");

holder.child.value = 1.5;
assertEqual(holder.child.postIncrement(), 1.5, "fractional post increment result");
assertEqual(holder.child.value, 2.5, "fractional post increment field");
assertEqual(holder.child.preIncrement(), 3.5, "fractional pre increment result");
assertEqual(holder.child.value, 3.5, "fractional pre increment field");
assertEqual(holder.child.postDecrement(), 3.5, "fractional post decrement result");
assertEqual(holder.child.value, 2.5, "fractional post decrement field");
assertEqual(holder.child.preDecrement(), 1.5, "fractional pre decrement result");
assertEqual(holder.child.value, 1.5, "fractional pre decrement field");
holder.child.value = 1 / 0;
assertEqual(holder.child.postIncrement(), 1 / 0, "positive infinity postfix result");
holder.child.value = -1 / 0;
assertEqual(holder.child.postDecrement(), -1 / 0, "negative infinity postfix result");
holder.child.value = 0 / 0;
assertNaN(holder.child.postIncrement(), "NaN postfix result");

interface Pair { left: number; right: number; }
const pair: Pair = { left: 10, right: 20 };
let keyCalls = 0;
let pairReceivers = 0;
function pairReceiver(): Pair {
  pairReceivers++;
  return pair;
}
function key(): "left" | "right" {
  keyCalls++;
  return keyCalls % 2 === 1 ? "left" : "right";
}

assertEqual(pairReceiver()[key()]++, 10, "computed post increment result");
assertEqual(keyCalls, 1, "post increment key evaluated more than once");
assertEqual(++pairReceiver()[key()], 21, "computed pre increment result");
assertEqual(keyCalls, 2, "pre increment key evaluated more than once");
assertEqual(pairReceiver()[key()]--, 11, "computed post decrement result");
assertEqual(keyCalls, 3, "post decrement key evaluated more than once");
assertEqual(--pairReceiver()[key()], 20, "computed pre decrement result");
assertEqual(keyCalls, 4, "pre decrement key evaluated more than once");
assertEqual(pair.left, 10, "computed left field");
assertEqual(pair.right, 20, "computed right field");
assertEqual(pairReceivers, 4, "computed receiver evaluated more than once");

pair.left = 1.5;
pair.right = 2.5;
assertEqual(pairReceiver()[key()]++, 1.5, "fractional computed post increment");
assertEqual(++pairReceiver()[key()], 3.5, "fractional computed pre increment");
assertEqual(pairReceiver()[key()]--, 2.5, "fractional computed post decrement");
assertEqual(--pairReceiver()[key()], 2.5, "fractional computed pre decrement");
assertEqual(keyCalls, 8, "fractional key evaluated more than once");
assertEqual(pairReceivers, 8, "fractional receiver evaluated more than once");
assertEqual(pair.left, 1.5, "fractional computed left field");
assertEqual(pair.right, 2.5, "fractional computed right field");

const values: number[] = [];
values.push(10);
values.push(20);
let indexCalls = 0;
let arrayReceivers = 0;
function arrayReceiver(): number[] {
  arrayReceivers++;
  return values;
}
function index(): number {
  indexCalls++;
  return indexCalls % 2 === 1 ? 0 : 1;
}
assertEqual(arrayReceiver()[index()]++, 10, "array post increment result");
assertEqual(++arrayReceiver()[index()], 21, "array pre increment result");
assertEqual(arrayReceiver()[index()]--, 11, "array post decrement result");
assertEqual(--arrayReceiver()[index()], 20, "array pre decrement result");
assertEqual(indexCalls, 4, "array index evaluated more than once");
assertEqual(arrayReceivers, 4, "array receiver evaluated more than once");
assertEqual(values[0], 10, "array first element");
assertEqual(values[1], 20, "array second element");

// Indexed array writes outside the current length are guarded and ignored.
let outsideCalls = 0;
function outsideIndex(): number {
  outsideCalls++;
  return outsideCalls === 1 ? -1 : 9;
}
++arrayReceiver()[outsideIndex()];
--arrayReceiver()[outsideIndex()];
assertEqual(outsideCalls, 2, "outside index evaluated more than once");
assertEqual(arrayReceivers, 6, "outside receiver evaluated more than once");
assertEqual(values.length, 10, "an update past the end grows the array, as in JavaScript");
assertEqual(values[0], 10, "outside update changed first element");
assertEqual(values[1], 20, "outside update changed second element");
assertNaN(arrayReceiver()[outsideIndex()]++, "outside postfix increment must return NaN");
assertNaN(arrayReceiver()[outsideIndex()]--, "outside postfix decrement must return NaN");
assertEqual(outsideCalls, 4, "outside postfix index evaluated more than once");
assertEqual(arrayReceivers, 8, "outside postfix receiver evaluated more than once");
assertEqual(values.length, 10, "outside postfix update changed array length");
assertEqual(values[0], 10, "outside postfix update changed first element");
assertEqual(values[1], 20, "outside postfix update changed second element");

console.log("CLASS_PROPERTY_UPDATES_PASS");
