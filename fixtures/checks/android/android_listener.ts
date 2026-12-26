// Functions of the program where Java asks for an interface: one that needs a single method takes the function itself.
// Runs on a device: bun scripts/android/run-on-art.ts fixtures/checks/android/android_listener.ts --serial=<device>
import { console } from "native:console";
import { abi } from "native:ffi";
import type { i32 } from "native:ffi";
import { ArrayList, Comparator, Iterator } from "android:java.util";
import { Thread } from "android:java.lang";
import { Caller, Watch } from "./kotlin/Caller.kt";

let failed = 0;
function check(what: string, isRight: boolean): void {
  if (isRight) return;
  failed += 1;
  console.log(`FAILED ${what}`);
}
function said(run: () => void): string {
  try { run(); } catch (error) { return error instanceof Error ? error.message : "something else"; }
  return "nothing";
}

function all(): void {
  let ran = 0;
  const thread = new Thread(() => { ran += 1; });
  thread.run();
  thread.run();
  check("a function where Java asks for a Runnable", ran === 2);

  const list = new ArrayList();
  for (const one of ["pear", "fig", "banana"]) list.add(one);
  list.sort((a, b) => (a?.toString() ?? "").length - (b?.toString() ?? "").length);
  check("an answer that is an int", list.toString() === "[fig, pear, banana]");
  const down = Comparator.implement({ compare: (a, b) => (b?.toString() ?? "").length - (a?.toString() ?? "").length });
  list.sort(down);
  check("an object made of functions", list.toString() === "[banana, pear, fig]");
  list.sort(down.reversed());
  check("a method that the interface does itself", list.toString() === "[fig, pear, banana]");
  check("equals, hashCode and toString", down.equals(down) && !down.equals(list) && down.hashCode() === down.hashCode() && down.toString() === "java.util.Comparator");
  check("a text is not a whole number", said(() => { list.sort(() => 0.5); }).includes("0.5 is not a whole number"));
  check("an error of the program goes through Java", said(() => { new Thread(() => { throw new Error("no more"); }).run(); }).includes("no more"));

  let left = 3;
  const count = Iterator.implement({ hasNext: () => left > 0, next: () => { left -= 1; return `item ${left}`; } });
  let texts = "";
  while (count.hasNext()) texts += `${count.next()?.toString() ?? "null"} `;
  check("two methods, a boolean and an object", texts === "item 2 item 1 item 0 ");

  const caller = new Caller();
  const heard: string[] = [];
  const watch = Watch.implement({
    every: (flag, small, letter, whole, long, half, wide, text, bytes, list, other) => {
      heard.push([flag, small, letter, whole, long, half, wide, text, bytes.length, list.join("+"), other?.toString() ?? "none"].join());
      return `${text}!`;
    },
    big: () => 9007199254740991,
    letter: () => 233,
    maybe: () => null,
  });
  check("every type, both ways", caller.every(watch) === "ação! 9007199254740991 é null own 7" && heard.join() === "true,-3,233,-70000,5000000000,0.5,1.25,ação,3,a+b,none");
  check("one given in the place of its own", caller.every(Watch.implement({ every: () => "", big: () => 1, letter: () => 65, maybe: () => "x", own: (n) => `mine ${n}` })) === " 1 A x mine 7");
  check("a long that a number cannot hold", said(() => { caller.tooBig((n) => { heard.push(String(n)); }); }).includes("a number cannot hold"));
  check("another thread that waits hears why not", caller.fromAnother(watch).includes("another thread"));

  // Java holds the last one alone: the others are given back.
  for (let i = 0; i < 20000; i += 1) caller.keep((n) => { ran += n; });
  ran = 0;
  caller.tell(5);
  check("the last of many", ran === 5);
}

@abi("value", "raw-return")
function Java_Run_result(): i32 {
  try { all(); } catch (error) { console.log(error instanceof Error ? error.message : "threw"); return 99; }
  return failed;
}
