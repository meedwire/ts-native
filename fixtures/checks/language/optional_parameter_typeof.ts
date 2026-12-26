import { console } from "native:console";

function equal(actual: string, expected: string): void {
  if (actual !== expected) throw new Error("OPTIONAL_TYPEOF " + actual + " != " + expected);
}
function optional(fn?: () => number, text?: string, count?: number): void {
  equal(typeof fn, fn === undefined ? "undefined" : "function");
  equal(typeof text, text === undefined ? "undefined" : "string");
  equal(typeof count, count === undefined ? "undefined" : "number");
  if (typeof fn === "function" && fn() !== 7) throw new Error("OPTIONAL_TYPEOF invocation");
}
class Callback {
  calls: number = 0;
  constructor(fn?: () => void) {
    if (typeof fn === "function") { fn(); this.calls++; }
  }
}
let calls = 0;
const missing = new Callback();
const present = new Callback(() => { calls++; });
if (calls !== 1 || missing.calls !== 0 || present.calls !== 1) throw new Error("OPTIONAL_TYPEOF constructor");
optional();
optional(() => 7, "present", 3);
const arrow = (fn?: () => number): string => typeof fn;
equal(arrow(), "undefined");
equal(arrow(() => 7), "function");
function defaulted(fn: () => number = () => 7): number {
  equal(typeof fn, "function");
  return fn();
}
if (defaulted() !== 7 || defaulted(() => 9) !== 9) throw new Error("OPTIONAL_TYPEOF default");
console.log("OPTIONAL_PARAMETER_TYPEOF_PASS");
