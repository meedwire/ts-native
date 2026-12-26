// Node's Buffer against Node: a Uint8Array subclass; encodings (utf8 with
// U+FFFD replacement, latin1, ascii, hex, base64, base64url, utf16le), from/
// alloc/concat/compare/byteLength, slice as a view, write, fill, search, copy,
// integer and float reads/writes and their range errors.
import { console } from "native:console";
import { Buffer } from "native:buffer";
import type { BufferEncoding } from "native:buffer";
import { JSON } from "native:json";
import "native:string";

function codeOf(error: unknown): string {
  if (error instanceof Error && "code" in error) return "" + error.code;
  return "none";
}

const text = Buffer.from("héllo wörld €");
console.log("utf8 " + text.length + " " + text.toString() + " " + (text instanceof Uint8Array) + " " + Buffer.isBuffer(text) + " " + Buffer.isBuffer(new Uint8Array(1)));
const encodings: BufferEncoding[] = ["hex", "base64", "base64url", "latin1", "ascii", "utf16le"];
for (const encoding of encodings) {
  console.log(encoding + " " + text.toString(encoding) + " | " + Buffer.from(text.toString(encoding), encoding).length);
}
console.log("decode " + Buffer.from("aGk/Pz8=", "base64").toString() + " " + Buffer.from("aGk_Pz8", "base64url").toString() + " " +
  Buffer.from("zz00ff", "hex").length + " " + Buffer.from("ab cd", "hex").length);
console.log("invalid utf8 " + JSON.stringify(Buffer.from([0x61, 0xff, 0xc3, 0x28, 0xe2, 0x82, 0x62]).toString()));
console.log("byteLength " + Buffer.byteLength("héllo") + " " + Buffer.byteLength("héllo", "latin1") + " " + Buffer.byteLength("aGVsbG8=", "base64") + " " + Buffer.byteLength("€", "utf16le"));

const view = text.slice(1, 3);
view[0] = 0x45;
console.log("slice is a view " + text[1] + " " + view.length + " " + text.subarray(-3).toString("hex"));
const joined = Buffer.concat([Buffer.from("ab"), Buffer.from([0x63]), new Uint8Array([0x64])]);
console.log("concat " + joined.toString() + " " + Buffer.concat([joined, joined], 5).toString() + " " + Buffer.concat([]).length);
console.log("compare " + Buffer.compare(Buffer.from("a"), Buffer.from("b")) + " " + Buffer.from("b").compare(Buffer.from("a")) + " " +
  Buffer.from("abc").equals(Buffer.from("abc")) + " " + Buffer.from("abc").compare(Buffer.from("xbcx"), 1, 3, 1, 3));

const target = Buffer.alloc(10, ".");
console.log("write " + target.write("héllo", 2) + " " + target.toString() + " " + target.write("€€", 8) + " " + target.toString("hex"));
console.log("fill " + Buffer.alloc(7).fill("ab").toString() + " " + Buffer.alloc(4, 0x41).toString() + " " + Buffer.alloc(6).fill("6162", "hex").toString() + " " +
  Buffer.alloc(3, "xyz", "latin1").toString());
const haystack = Buffer.from("this is a buffer, a buffer");
console.log("search " + haystack.indexOf("buffer") + " " + haystack.lastIndexOf("buffer") + " " + haystack.indexOf(0x61) + " " +
  haystack.includes(Buffer.from("is a")) + " " + haystack.indexOf("buffer", 11) + " " + haystack.indexOf("zz"));
const copySource = Buffer.from("123456");
const copyTarget = Buffer.alloc(4, "-");
console.log("copy " + copySource.copy(copyTarget, 1, 2) + " " + copyTarget.toString());

const numbers = Buffer.alloc(16);
numbers.writeUInt32BE(0xdeadbeef, 0);
numbers.writeInt16LE(-2, 4);
numbers.writeUInt16BE(513, 6);
numbers.writeDoubleLE(1.5, 8);
console.log("ints " + numbers.readUInt32BE(0).toString(16) + " " + numbers.readUInt32LE(0).toString(16) + " " + numbers.readInt16LE(4) + " " +
  numbers.readUInt16BE(6) + " " + numbers.readInt8(4) + " " + numbers.readDoubleLE(8) + " " + numbers.readUIntBE(0, 3) + " " + numbers.readIntLE(4, 2));
const floats = Buffer.alloc(8);
floats.writeFloatBE(0.5, 0);
floats.writeInt32LE(-123456, 4);
console.log("floats " + floats.toString("hex") + " " + floats.readFloatBE(0) + " " + floats.readInt32LE(4) + " " + JSON.stringify(Buffer.from([1, 2, 3]).toJSON()));

for (const attempt of [() => numbers.readUInt32BE(13), () => numbers.writeUInt8(256, 0), () => Buffer.alloc(-1), () => numbers.readUIntBE(0, 7)]) {
  try {
    attempt();
  } catch (error) {
    if (error instanceof RangeError) console.log("range " + error.name + " " + codeOf(error));
  }
}
const swapped = Buffer.from([1, 2, 3, 4]).swap16();
console.log("swap " + swapped.join(",") + " " + Buffer.from([1, 2, 3, 4]).swap32().join(",") + " " + Buffer.isEncoding("UTF-8") + " " + Buffer.isEncoding("nope"));
let total = 0;
for (const byte of Buffer.from([1, 2, 3])) total += byte;
console.log("iterate " + total + " " + Buffer.from([5, 6]).map((value) => value * 2).join(","));
console.log("NATIVE_BUFFER_NODE_DONE");
