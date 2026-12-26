import { console } from "native:console";

class StaticDefaults {
  static sixth(a: number, b: number, c: number, d: number, e: number, timeout = 5000): number {
    if (a !== 1 || b !== 2 || c !== 3 || d !== 4 || e !== 5) throw new Error("STATIC_REQUIRED_ARGS");
    return timeout;
  }
}

const direct = StaticDefaults.sixth(1, 2, 3, 4, 5);
if (direct !== 5000) throw new Error("STATIC_DEFAULT_STACK");
if (StaticDefaults.sixth(1, 2, 3, 4, 5, 42) !== 42) throw new Error("STATIC_EXPLICIT_STACK");
console.log("OMITTED_STATIC_STACK_PASS");

const aliased = StaticDefaults.sixth;
if (aliased(1, 2, 3, 4, 5) !== 5000) throw new Error("ALIASED_DEFAULT_STACK");
console.log("OMITTED_ALIAS_STACK_PASS");

function twoDefaults(a: number, b: number, c: number, d: number, e: number,
  sixth = 6, seventh = 7): number {
  if (a !== 1 || b !== 2 || c !== 3 || d !== 4 || e !== 5) throw new Error("CLOSURE_REQUIRED_ARGS");
  return sixth * 10 + seventh;
}

const callback = twoDefaults;
if (callback(1, 2, 3, 4, 5) !== 67) throw new Error("CLOSURE_DEFAULT_STACK");
console.log("OMITTED_TWO_STACK_PASS");
