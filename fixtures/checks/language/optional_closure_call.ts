import { console } from "native:console";

interface Callbacks {
  read?: (value: number) => number;
}

let visits = 0;
let evaluations = 0;
function receiver(props: Callbacks): Callbacks {
  visits += 1;
  return props;
}
function argument(): number {
  evaluations += 1;
  return 7;
}
function invoke(props: Callbacks): number | undefined {
  return receiver(props).read?.(argument());
}
function direct(fn?: (n: number) => number): number | undefined {
  return fn?.(argument());
}
function nested(props?: Callbacks): number | undefined {
  return props?.read?.(argument());
}

if (invoke({}) !== undefined || direct() !== undefined ||
    nested() !== undefined || nested({}) !== undefined) throw new Error("absent result");
if (visits !== 1 || evaluations !== 0) throw new Error("optional call evaluated an argument");
const plus = (n: number) => n + 1;
if (invoke({ read: plus }) !== 8 || direct(plus) !== 8 || nested({ read: plus }) !== 8) {
  throw new Error("present result");
}
console.log("OPTIONAL_CLOSURE", visits, evaluations);
