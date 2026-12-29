// util.inspect and util.format of the objects of the library: Map, Set, dates, regular expressions, bytes and promises, against Node.
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { Date } from "native:date";
import { Map } from "native:map";
import { Set } from "native:set";
import { format, inspect } from "native:util";

const ages = new Map<string, number>([["ana", 1], ["bia", 2], ["caio", 3]]);
console.log(inspect(ages), inspect(new Map<string, number>()), inspect({ ages }));
ages.delete("bia");
console.log(inspect(ages), inspect(new Set<string>(["a", "b"])), inspect(new Set<number>()));
console.log(inspect(new Map<object, object>([[{ id: 1 }, new Set<number>([1])], [[1, 2], { deep: { deeper: { deepest: 1 } } }]])));
console.log(inspect({ a: { b: { c: new Map<string, number>([["x", 1]]), d: new Set<number>([1]), e: new Uint8Array(1), f: new Map<string, number>() } } }));
const big = new Set<number>();
for (let at = 0; at < 120; at++) big.add(at);
console.log(inspect(big));
const long = new Map<string, string>();
for (let at = 0; at < 8; at++) long.set("key number " + at, "a value that takes some room " + at);
console.log(inspect(long));

for (const ms of [0, 1, -1, 951782400000, 1709164800000, 1735689599999, -62167219200000, -62198755200000, 253402300800000, 8640000000000000, -8640000000000000]) console.log(inspect(new Date(ms)));
console.log(inspect(new Date(NaN)), inspect({ when: new Date(5) }), inspect([/a\/b/gi, /(?:)/]));

console.log(inspect(new Uint8Array([1, 2, 3])), inspect(new Int8Array([-1, 127])), inspect(new Uint8ClampedArray([300])), inspect(new Int16Array([-300])), inspect(new Uint16Array([65535])));
console.log(inspect(new Int32Array([-70000])), inspect(new Uint32Array([4294967295])), inspect(new Float32Array([1.5, -0])), inspect(new Float64Array([0.1, NaN, Infinity])), inspect(new Uint8Array(0)));
console.log(inspect(new Uint8Array(130)), inspect(new Float64Array(8)), inspect(new Uint8Array([1, 2, 3, 4]).subarray(1, 3)));
console.log(inspect(Buffer.from("hello")), inspect(Buffer.alloc(0)), inspect(Buffer.alloc(51)), inspect(Buffer.alloc(60)), inspect([Buffer.from("a")]));
console.log(inspect(new Uint8Array([1, 255]).buffer), inspect(new ArrayBuffer(120)), inspect(new DataView(new ArrayBuffer(4), 1, 2)));

console.log(inspect(Promise.resolve([1])), inspect(new Promise<number>(() => {})), inspect({ p: Promise.resolve("a") }));
interface Holder {
  all: Map<string, object>;
}
const holder: Holder = { all: new Map<string, object>() };
holder.all.set("self", holder);
console.log(inspect(holder), inspect(holder.all));
console.log(format("%s %s %O", new Map<string, number>([["a", 1]]), new Set<number[]>([[1]]), new Uint8Array(2)), format("%j", { when: 1 }), format(new Date(0), /a/));
