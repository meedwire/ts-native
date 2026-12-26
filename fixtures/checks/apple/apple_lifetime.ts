// 100 thousand calls of each kind give back every object: a shared object ends with the count that it had, and a list that stayed alive
// would hold it once more.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { autoreleasepool, NSFileManager, NSMutableArray, NSObject, NSURL } from "apple:Foundation";

const N = 100000;
const countOf = foreign.lib("c").fn<(object: ptr) => usize>("CFGetRetainCount");
const shared = NSObject.new(), list = NSMutableArray.array();
list.addObject(shared);
const files = NSFileManager.defaultManager;

function check(what: string, work: () => void): void {
  const before = countOf(shared.nativeReference);
  for (let i = 0; i < N; i += 1) work();
  const left = countOf(shared.nativeReference) - before;
  if (left !== 0) throw new Error(what + ": " + left + " left");
}
check("an object that comes back", () => { list.objectAtIndex(0); });
check("a list that is made", () => { NSMutableArray.arrayWithObject(shared); });
check("a copy, which is ours", () => { list.mutableCopy(); });
check("a list that crosses", () => { NSMutableArray.arrayWithArray([shared, shared]); });
check("a text and an error in the way", () => {
  const mine = NSMutableArray.arrayWithObject(shared);
  try { mine.objectAtIndex(-1); } catch { return; }
  throw new Error("it was to throw");
});
check("a null answer", () => { NSMutableArray.arrayWithObject(shared).indexOfObject(shared); NSURL.URLWithString("http://[") ?? list.lastObject; });
check("calls that share a pool", () => {
  const count = autoreleasepool(() => {
    autoreleasepool(() => { NSMutableArray.arrayWithObject(shared); });
    try { autoreleasepool(() => { NSMutableArray.arrayWithObject(shared).objectAtIndex(-1); }); } catch { return NSMutableArray.arrayWithObject(shared).count; }
    throw new Error("it was to throw");
  });
  if (count !== 1) throw new Error("the answer of a pool: " + count);
});
let thrown = 0;
for (let i = 0; i < 2000; i += 1) { try { files.removeItemAtPath("/not/here"); } catch { thrown += 1; } }
if (thrown !== 2000) throw new Error("errors: " + thrown);
console.log("APPLE_LIFETIME_DONE");
