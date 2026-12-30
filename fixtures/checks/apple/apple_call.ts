// macOS answering through `apple:`: what goes in and comes out of each kind, and what is refused.
import "native:string";
import { console } from "native:console";
import { NSPasteboard, NSPasteboardTypeString } from "apple:AppKit";
import { NSData, NSFileManager, NSMutableArray, NSMutableDictionary, NSNumber, NSObject, NSProcessInfo, NSRunLoopCommonModes, NSString, NSURL } from "apple:Foundation";

function check(what: string, ok: boolean): void { if (!ok) throw new Error(what); }
function said(work: () => void): string {
  try { work(); } catch (error) { return error instanceof Error ? error.name + ": " + error.message : "?"; }
  return "nothing";
}

const url = NSURL.URLWithString("https://a.b/c?d=ção") ?? NSURL.fileURLWithPath("/");
check("text", url.host === "a.b" && url.path === "/c");
check("nothing", NSMutableArray.array().firstObject === null);

const list = NSMutableArray.array();
list.addObject("one");
list.addObject(url);
list.addObject(new Uint8Array([1, 0, 255]));
check("whole", list.count === 3 && list.indexOfObject("one") === 0);
check("NSNotFound", list.indexOfObject("missing") === 9223372036854775807);
check("too large for a number", said(() => { NSString.stringWithString("9223372036854775806").longLongValue; }) === "RangeError: apple: the system answered an integer that a number cannot hold");
check("negative", NSNumber.numberWithInteger(-5).integerValue === -5 && NSNumber.numberWithDouble(1.5).doubleValue === 1.5);
check("not a whole of the system", said(() => { list.objectAtIndex(-1); }).startsWith("RangeError: apple: -1 is not a whole number from 0"));

const second = list.objectAtIndex(1);
check("the class of an object", NSURL.cast(second)?.host === "a.b" && NSString.cast(second) === null && second instanceof NSObject);
check("a value inside a list", NSString.cast(list.objectAtIndex(0))?.nativeValue === "one" && NSData.cast(list.objectAtIndex(2))?.nativeValue.join() === "1,0,255");

const all = NSMutableDictionary.dictionaryWithDictionary(NSMutableDictionary.dictionary());
all.setObjectForKey("a\u0000b", "k");
check("a text with a zero", NSString.cast(all.objectForKey("k") ?? url)?.nativeValue === "a\u0000b");

const board = NSPasteboard.pasteboardWithUniqueName();
board.clearContents();
check("two arguments", board.setStringForType("ção 😀", NSPasteboardTypeString) && board.stringForType(NSPasteboardTypeString) === "ção 😀");
check("a list of text", (board.types ?? []).includes(NSPasteboardTypeString));
board.releaseGlobally();

const files = NSFileManager.defaultManager;
check("an error of the system", said(() => { files.removeItemAtPath("/not/here"); }).startsWith("Error: "));
check("a list of objects", files.contentsOfDirectoryAtPath("/").includes("usr"));
check("bytes", (files.contentsAtPath("/etc/hosts") ?? new Uint8Array(0)).length > 0);
check("another object", NSProcessInfo.processInfo.arguments.length === 1);
// The system knows some of its texts by where they are, and not by what they say: `NSRunLoopCommonModes` is one.
const modes = NSMutableArray.array();
modes.addObject(NSRunLoopCommonModes);
check("a text of the system is the one that it has", modes.indexOfObjectIdenticalTo(NSRunLoopCommonModes) === 0);
console.log("APPLE_CALL_DONE");
