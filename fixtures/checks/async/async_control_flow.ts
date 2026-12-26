import { console } from "native:console";

// JavaScript async semantics, checked line by line against Node: the body runs
// synchronously up to the first await, every continuation is a microtask, and
// await works in any position — inside try/catch/finally, loop conditions and
// updates, switch, labeled loops and the middle of expressions.

function message(error: unknown): string {
  return error instanceof Error ? error.message : "?";
}

async function num(value: number): Promise<number> {
  await 0;
  return value;
}

async function str(value: string): Promise<string> {
  await 0;
  return value;
}

async function bool(value: boolean): Promise<boolean> {
  await 0;
  return value;
}

async function fail(text: string): Promise<number> {
  await 0;
  throw new Error(text);
}

async function caseTryCatch(): Promise<void> {
  try {
    await fail("boom");
    console.log("B unreachable");
  } catch (error) {
    console.log("B caught " + message(error));
  }
}

async function caseFinally(mode: number): Promise<string> {
  try {
    await 0;
    if (mode === 1) throw new Error("c-throw");
    if (mode === 2) return "c-return";
    console.log("C body " + mode);
  } finally {
    await 0;
    console.log("C finally " + mode);
  }
  return "c-normal";
}

async function caseExpressions(flag: boolean): Promise<void> {
  const sum = (await num(2)) + (await num(3)) * 2;
  console.log("D sum " + sum);
  console.log("D args " + (await str("x")) + "-" + (await num(1)));
  const picked = flag ? await num(10) : await num(20);
  console.log("D conditional " + picked);
  const either = (await bool(false)) || (await bool(true));
  console.log("D logical " + either);
  let compound = 5;
  compound += await num(4);
  console.log("D compound " + compound);
}

async function caseLoops(): Promise<void> {
  let i = 0;
  let total = 0;
  while ((await num(i)) < 5) {
    if (i === 3) {
      i++;
      continue;
    }
    total += await num(i);
    i++;
  }
  console.log("E while " + total);

  let acc = 0;
  for (let k = 0; k < 4; k = k + (await num(1))) {
    if (k === 2) continue;
    acc += k;
  }
  console.log("E for " + acc);

  const items = [3, 4, 5];
  let product = 1;
  for (const item of items) {
    product *= await num(item);
    if (product > 50) break;
  }
  console.log("E forOf " + product);

  let rounds = 0;
  do {
    rounds += await num(1);
  } while (rounds < 3);
  console.log("E doWhile " + rounds);

  outer: for (let a = 0; a < 3; a++) {
    for (let b = 0; b < 3; b++) {
      await 0;
      if (b === 1) continue outer;
      if (a === 2) break outer;
      console.log("E pair " + a + "," + b);
    }
  }
}

async function caseSwitch(x: number): Promise<string> {
  switch (await num(x)) {
    case 1:
      return "one";
    case 2: {
      const two = await str("two");
      return two;
    }
    default:
      await 0;
      return "other";
  }
}

async function caseNested(): Promise<void> {
  try {
    try {
      await fail("inner");
    } catch (error) {
      console.log("G inner caught " + message(error));
      await 0;
      throw new Error("rethrow");
    } finally {
      console.log("G inner finally");
    }
  } catch (error) {
    console.log("G outer caught " + message(error));
  }
}

async function caseClosure(): Promise<void> {
  let count = 0;
  const bump = (): void => {
    count = count + 1;
  };
  bump();
  await 0;
  bump();
  await num(1);
  bump();
  console.log("H count " + count);
}

async function factorial(n: number): Promise<number> {
  if (n <= 1) return 1;
  return n * (await factorial(n - 1));
}

async function adopt(): Promise<number> {
  return num(42);
}

const addAsync = async (a: number, b: number): Promise<number> => (await num(a)) + b;

class Service {
  base = 10;
  async plus(n: number): Promise<number> {
    await 0;
    return this.base + n;
  }
}

async function tick(name: string, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    console.log(name + i);
    await 0;
  }
}

async function runAll(): Promise<void> {
  console.log("A start");
  await 0;
  console.log("A resumed");
  await caseTryCatch();
  for (let mode = 0; mode < 3; mode++) {
    try {
      console.log("C result " + (await caseFinally(mode)));
    } catch (error) {
      console.log("C rethrown " + message(error));
    }
  }
  await caseExpressions(true);
  await caseLoops();
  console.log("F " + (await caseSwitch(1)) + " " + (await caseSwitch(2)) + " " + (await caseSwitch(3)));
  await caseNested();
  await caseClosure();
  console.log("I factorial " + (await factorial(5)));
  console.log("J adopt " + (await adopt()));
  console.log("K arrow " + (await addAsync(2, 3)));
  console.log("L method " + (await new Service().plus(5)));
  const first = tick("x", 2);
  const second = tick("y", 2);
  await first;
  await second;
  console.log("ASYNC_CONTROL_FLOW_DONE");
}

runAll();
console.log("SYNC_END");
