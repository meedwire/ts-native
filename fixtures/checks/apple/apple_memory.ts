// `apple:` with structures by value, memory of the program, and objects that a host hands over as an address.
import "native:string";
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { CGRectContainsPoint, CGRectIntersectsRect } from "apple:CoreGraphics";
import type { CGRect } from "apple:CoreGraphics";
import { NSAffineTransform, NSMutableArray, NSMutableData, NSMutableString, NSObject, NSProcessInfo, NSURL, NSValue } from "apple:Foundation";
import { CALayer } from "apple:QuartzCore";

function check(what: string, ok: boolean): void { if (!ok) throw new Error(what); }
function said(work: () => void): string {
  try { work(); } catch (error) { return error instanceof Error ? error.name + ": " + error.message : "?"; }
  return "nothing";
}

const frame: CGRect = { origin: { x: 1.5, y: -2 }, size: { width: 30, height: 40.25 } };
const back = NSValue.valueWithRect(frame).rectValue;
check("four reals", back.origin.x === 1.5 && back.origin.y === -2 && back.size.width === 30 && back.size.height === 40.25);
const range = NSValue.valueWithRange({ location: 3, length: 4 }).rangeValue;
check("two words", range.location === 3 && range.length === 4);
const text = NSMutableString.stringWithString("one two");
text.replaceCharactersInRangeWithString({ location: 4, length: 3 }, "three");
check("a structure before a text", text.substringWithRange({ location: 0, length: 9 }) === "one three");
check("a field out of its range", said(() => { NSValue.valueWithRange({ location: -1, length: 1 }); }).startsWith("RangeError: apple: -1"));

const turn = NSAffineTransform.new();
turn.transformStruct = { m11: 1, m12: 2, m21: 3, m22: 4, tX: 5, tY: 6 };
const { m11, m12, m21, m22, tX, tY } = turn.transformStruct;
check("a structure in memory", [m11, m12, m21, m22, tX, tY].join() === "1,2,3,4,5,6");
const process = NSProcessInfo.processInfo, version = process.operatingSystemVersion;
check("what the system fills", version.majorVersion >= 14);
check("three words", process.isOperatingSystemAtLeastVersion(version) && !process.isOperatingSystemAtLeastVersion({ ...version, majorVersion: version.majorVersion + 1 }));

const outer = CALayer.new(), inner = CALayer.new();
inner.frame = { origin: { x: 10, y: 20 }, size: { width: 5, height: 5 } };
outer.addSublayer(inner);
const moved = inner.convertRectToLayer({ origin: { x: 1, y: 2 }, size: { width: 3, height: 4 } }, outer);
check("a structure for another, with an object", moved.origin.x === 11 && moved.origin.y === 22 && moved.size.height === 4);
check("a function of C", CGRectContainsPoint(frame, { x: 2, y: 0 }) && !CGRectContainsPoint(frame, { x: 1, y: 0 }) && CGRectIntersectsRect(frame, moved));

const malloc = foreign.lib("c").fn<(bytes: usize) => ptr>("malloc"), memory = malloc(4);
mem.writeU32(memory, 0, 0x04030201);
const data = NSMutableData.dataWithLength(0);
data?.appendBytesLength(memory, 4);
const bytes = data === null ? null : data.mutableBytes;
check("memory", data !== null && data.length === 4 && bytes !== null && mem.readU8(bytes, 0) === 1 && mem.readU8(bytes, 3) === 4);

const list = NSMutableArray.array();
list.addObject("one");
const address = list.nativeReference, same = NSMutableArray.fromPointer(address);
same.addObject("two");
check("the object at an address", list.count === 2);
check("an address of another class", said(() => { NSURL.fromPointer(address); }) === "TypeError: apple: the object at this address is not a NSURL");
check("no address", said(() => { NSObject.fromPointer(0); }).startsWith("Error: apple: "));
same.nativeRelease();
check("given back before the end", said(() => { same.addObject("three"); }) === "Error: native: the object was already released" && list.count === 2);
same.nativeRelease();
console.log("APPLE_MEMORY_DONE");
