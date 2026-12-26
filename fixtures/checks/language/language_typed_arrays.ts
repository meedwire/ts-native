// Typed arrays and DataView against Node: element conversion of each kind,
// views sharing a buffer, compound assignment and ++ on elements, the methods
// of %TypedArray%.prototype, statics, for...of and the RangeErrors.
import { console } from "native:console";

const bytes = new Uint8Array(6);
bytes[0] = 300;
bytes[1] = -1;
bytes[2] += 7;
bytes[3]++;
++bytes[4];
bytes[5] = 1.9;
bytes[5] *= 3;
console.log("u8 " + bytes.join(",") + " " + bytes[99] + " " + bytes.length + " " + bytes.byteLength + " " + (bytes instanceof Uint8Array));

const shared = new ArrayBuffer(8);
const whole = new Uint8Array(shared);
const middle = new Uint8Array(shared, 2, 4);
middle[0] = 0xab;
middle.fill(7, 1, 3);
console.log("view " + whole.join(",") + " offset " + middle.byteOffset + " sub " + whole.subarray(2, -2).join(",") + " slice " + whole.slice(-3).join(","));

const i8 = new Int8Array([127, 128, -129, 255]);
const u16 = new Uint16Array([65535, 65536, -1]);
const i16 = new Int16Array([40000, -40000]);
const u32 = new Uint32Array([4294967295, 4294967296, -1]);
const i32 = new Int32Array([2147483648, -2147483649]);
const f32 = new Float32Array([0.1, 1e40, -0.5]);
const f64 = new Float64Array([0.1, -2.25]);
const clamped = new Uint8ClampedArray([300, -5, 1.5, 2.5, 254.5]);
console.log("kinds " + [i8.join(" "), u16.join(" "), i16.join(" "), u32.join(" "), i32.join(" "), f32.join(" "), f64.join(" "), clamped.join(" ")].join(" | "));
console.log("sizes " + Uint8Array.BYTES_PER_ELEMENT + " " + f64.BYTES_PER_ELEMENT + " " + new Int32Array(3).byteLength);

const data = new Uint8Array([5, 1, 4, 2, 3]);
const copy = new Uint8Array(data);
copy.sort();
console.log("methods " + copy.join(",") + " " + data.indexOf(4) + " " + data.includes(9) + " " + data.lastIndexOf(5) + " " +
  data.map((value) => value * 2).join(",") + " " + data.filter((value) => value % 2 === 1).join(",") + " " +
  data.reduce((total, value) => total + value, 0) + " " + data.at(-1) + " " + data.findIndex((value) => value === 2));
data.copyWithin(0, 3);
data.reverse();
console.log("moved " + data.join(",") + " " + Uint8Array.from([1, 2, 3], (value) => value * 10).join(",") + " " + Uint8Array.of(9, 8).join(","));
const target = new Uint8Array(5);
target.set([1, 2], 1);
target.set(new Uint8Array([9, 9]), 3);
let sum = 0;
for (const value of target) sum += value;
console.log("set " + target.join(",") + " sum " + sum + " " + target.toString());

const view = new DataView(new ArrayBuffer(24), 4);
view.setUint16(0, 0x1234);
view.setInt32(2, -2, true);
view.setFloat64(6, 1.25);
console.log("dataview " + view.getUint8(0) + " " + view.getUint8(1) + " " + view.getUint16(0, true) + " " + view.getInt32(2, true) + " " +
  view.getUint32(2) + " " + view.getFloat64(6) + " " + view.byteLength + " " + ArrayBuffer.isView(view));

try {
  new Uint8Array(-1);
} catch (error) {
  console.log("negative length " + (error instanceof RangeError));
}
try {
  new Uint16Array(new ArrayBuffer(3));
} catch (error) {
  console.log("odd buffer " + (error instanceof RangeError));
}
try {
  view.getUint32(18);
} catch (error) {
  console.log("dataview bounds " + (error instanceof RangeError));
}
console.log("LANGUAGE_TYPED_ARRAYS_DONE");
