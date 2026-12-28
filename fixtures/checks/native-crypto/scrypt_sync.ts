// crypto.scryptSync against Node: the RFC 7914 vectors that fit the default
// memory limit, long and binary inputs, the defaults (16 MB for each call),
// options under both names, and the errors with Node's messages, among them the
// exact byte where the memory limit starts to refuse.
import { console } from "native:console";
import { Buffer } from "native:buffer";
import crypto, { scryptSync, timingSafeEqual, type ScryptOptions } from "native:crypto";
import "native:string";

function errorLine(run: () => Buffer): string {
  try {
    return "ok " + run().toString("hex");
  } catch (error) {
    if (!(error instanceof Error)) return "thrown non-error";
    return error.name + ": " + error.message;
  }
}

// RFC 7914, section 12 (the last vector takes 1 GB and is left out).
console.log(scryptSync("", "", 64, { N: 16, r: 1, p: 1 }).toString("hex"));
console.log(scryptSync("password", "NaCl", 64, { N: 1024, r: 8, p: 16 }).toString("hex"));
console.log(scryptSync("pleaseletmein", "SodiumChloride", 64, { N: 16384, r: 8, p: 1 }).toString("hex"));

// A PIN as the shop keeps it: salt in hex, the defaults, compared in constant time.
const salt = "00112233445566778899aabbccddeeff";
const stored = scryptSync("4821", salt, 32);
console.log(stored.length, stored.toString("hex"));
console.log(timingSafeEqual(crypto.scryptSync("4821", salt, 32, { p: 0 }), stored));

const small: ScryptOptions = { cost: 4, blockSize: 2, parallelization: 3 };
for (const length of [0, 1, 31, 32, 33, 64, 100]) {
  console.log(length, scryptSync("senha é 🔑", Buffer.from([0, 255, 128, 1]), length, small).toString("base64"));
}
// Keys and salts around the 64-byte block of the hash.
for (const length of [51, 52, 55, 56, 63, 64, 65, 119, 128, 200]) {
  const text = "x".repeat(length);
  console.log(length, scryptSync(text, "s", 16, small).toString("hex"), scryptSync("p", text, 16, small).toString("hex"));
}
console.log(scryptSync(new Uint8Array([1, 2, 3]), new Uint8Array(0), 16, { N: 2, r: 1, p: 1 }).toString("hex"));
console.log(scryptSync("a", "b", 16, { N: 2, r: 3, p: 4000 }).toString("hex"));

console.log(errorLine(() => scryptSync("a", "b", -1)));
console.log(errorLine(() => scryptSync("a", "b", 1.5)));
console.log(errorLine(() => scryptSync("a", "b", 2147483648)));
console.log(errorLine(() => scryptSync("a", "b", NaN)));
const refused: ScryptOptions[] = [
  { N: 3 }, { N: 1 }, { N: -2 }, { N: 1.5 }, { N: 4294967296 }, { cost: 6 }, { r: -1 }, { p: 1.5 }, { blockSize: 0.5 },
  { maxmem: -1 }, { maxmem: 1.5 }, { maxmem: 9007199254740992 }, { N: 2, cost: 4 }, { r: 1, blockSize: 2 }, { p: 1, parallelization: 1 },
  { N: 32768 }, { maxmem: 16777216 }, { N: 65536, r: 1, maxmem: 1000000000 }, { N: 2, r: 1, p: 1073741824, maxmem: 1000000000 },
  { N: 2, r: 1, p: 2, maxmem: 767 }, { N: 2, r: 1, p: 2, maxmem: 768 }, { N: 1024, r: 8, p: 1, maxmem: 1051647 }, { N: 1024, r: 8, p: 1, maxmem: 1051648 },
];
for (const options of refused) console.log(errorLine(() => scryptSync("a", "b", 8, options)));
