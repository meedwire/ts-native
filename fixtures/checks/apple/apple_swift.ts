// A file of Swift beside the program: what it shows with `@objc`, with the types that it wrote, called like a class of Apple.
import { console } from "native:console";
import { NSURL } from "apple:Foundation";
import { Battery, KindFull, KindLow } from "./swift/battery.swift";
import { Spares } from "./swift/spares.swift";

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

const battery = Battery.initWithName("ção");
const name: string = battery.name;
check("a text that is never null", name === "ção");
check("a text that may be null", battery.owner() === null);
check("a static", Battery.level() === 0.5);
check("an enum", battery.kind === KindLow);
battery.kind = KindFull;
check("a property that changes", battery.kind === KindFull);
check("a list, and an object of Apple", battery.partsUrl(["a", "b"], NSURL.URLWithString("a:c")).join() === "a,b,a:c" && battery.partsUrl(["a"], null).join() === "a");
check("bytes", battery.bytes(new Uint8Array([1, 2, 3])).join() === "3,2,1");
check("an object of the file", battery.older().name === "ção, older");
const spares: Spares = battery.spares();
check("a class of another file, with a name of its own", spares.count === 3 && Spares.initWithCount(2).count === 2);
check("a function that throws", battery.use(1) === "used" && said(() => { battery.use(2); }).includes("it is empty"));
console.log(failed === 0 ? "APPLE_SWIFT_DONE" : "APPLE_SWIFT_FAILED");
