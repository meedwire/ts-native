import { console } from "native:console";
import process from "native:process";
import "native:string";

// One case in one process: `program` lists the cases, `program <case>` measures that one. The verdict is of
// packages/ts-native-compiler/src/library-growth.test.ts; here only the processor time of N and of 4N is printed.

/** A case: the first size, the largest one, and what prepares the input of a size and gives the work that is measured. */
export type Case = { name: string; start: number; most: number; make: (n: number) => () => number };

/** A measure has to take this long (microseconds) to say something. */
const ENOUGH = 8000;

function spent(): number {
  const usage = process.cpuUsage();
  return usage.user + usage.system;
}

let used = 0;
function once(work: () => number): number {
  const before = spent();
  used = (used + work()) % 1000000007;
  return spent() - before;
}

/** The best of three; a work that already takes a second is measured once. */
function best(work: () => number): number {
  let least = once(work);
  for (let turn = 1; turn < 3 && least < 1000000; turn++) {
    const time = once(work);
    if (time < least) least = time;
  }
  return least;
}

export function run(cases: Case[]): void {
  const wanted = process.argv[2];
  if (wanted === undefined) {
    for (const one of cases) console.log(one.name);
    return;
  }
  for (const one of cases) {
    if (one.name !== wanted) continue;
    let n = one.start;
    const fixed = process.argv[3];
    if (fixed !== undefined) n = Number(fixed);
    else while (n * 2 <= one.most && once(one.make(n)) < ENOUGH) n = n * 2;
    const small = best(one.make(n));
    const large = best(one.make(n * 4));
    console.log("case " + one.name + " " + n + " " + small + " " + large + " " + used);
  }
}
