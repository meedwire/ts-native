// `Promise.any` and `Promise.withResolvers` (KNOWN_ISSUES §679): the first value, the reasons in order when none comes, and a promise settled from outside.
import { console } from "native:console";
import "native:string";
import { setTimeout } from "native:timers";

const later = <T>(ms: number, value: T): Promise<T> => new Promise((done) => { setTimeout(() => done(value), ms); });
const fails = (ms: number, text: string): Promise<number> => new Promise((_, fail) => { setTimeout(() => fail(new Error(text)), ms); });

function told(error: unknown): string {
  if (!(error instanceof AggregateError)) return "other";
  return `${error.name}: ${error.message} [${error.errors.map((one: unknown) => one instanceof Error ? one.message : String(one)).join()}]`;
}

async function main(): Promise<void> {
  console.log(await Promise.any([later(20, "slow"), later(1, "fast")]));
  console.log(await Promise.any([fails(1, "x"), later(10, 7)]), await Promise.any([1, later(1, 2)]));
  const mixed: string | number = await Promise.any([Promise.reject(new Error("a")), Promise.resolve("text"), Promise.resolve(3)]);
  console.log(mixed);
  try {
    // In the order of the list, not of the time.
    await Promise.any([fails(10, "first"), fails(1, "second"), Promise.reject(new TypeError("third"))]);
  } catch (error) {
    console.log(told(error), error instanceof Error);
  }
  try {
    await Promise.any([]);
  } catch (error) {
    console.log(told(error));
  }
  console.log(await Promise.any([]).catch((error: unknown) => told(error)), await Promise.any([fails(1, "z")]).then(() => "no", (error: unknown) => told(error)));

  const { promise, resolve, reject } = Promise.withResolvers<number>();
  setTimeout(() => resolve(5), 1);
  console.log(await promise);
  resolve(6);
  reject(new Error("late"));
  console.log(await promise);
  const broken = Promise.withResolvers<string>();
  broken.reject(new RangeError("no"));
  console.log(await broken.promise.catch((error: unknown) => error instanceof RangeError ? error.message : "?"));
  const chained = Promise.withResolvers<string>();
  chained.resolve(later(1, "from another"));
  console.log(await chained.promise);

  // The order of what is already settled.
  const order: string[] = [];
  void Promise.any([Promise.resolve(1)]).then(() => order.push("any"));
  void Promise.resolve().then(() => order.push("one")).then(() => order.push("two")).then(() => order.push("three"));
  await later(5, 0);
  console.log(order.join());

  let sum = 0;
  for (let i = 0; i < 3000; i++) sum += await Promise.any([Promise.reject(new Error("e")), Promise.resolve(i)]);
  console.log(sum);
  console.log("PROMISE_ANY_DONE");
}
void main();
