// createHash and createHmac over inputs of any size: pieces that add up to more than
// 1 MB, one update above it, every edge of the block and of the length field, a copy
// in the middle of a block and HMAC keys around the block size. Checked against Node.
import { console } from "native:console";
import { Buffer } from "native:buffer";
import { createHash, createHmac } from "native:crypto";
import "native:string";

const ALGORITHMS = ["md5", "sha1", "sha256", "sha384", "sha512"];
const MEGABYTE = 1024 * 1024;

/** Bytes that differ from block to block, so that a lost or repeated one shows. */
const data = Buffer.alloc(3 * MEGABYTE);
for (let i = 0; i < data.length; i++) data[i] = (i * 31 + Math.floor(i / 251)) % 256;

for (const algorithm of ALGORITHMS) {
  const pieces = createHash(algorithm);
  for (let i = 0; i < 4; i++) pieces.update(data.subarray(i * 65536, i * 65536 + MEGABYTE / 2));
  console.log(algorithm, "4 x 512 KB", pieces.digest("hex"));
  console.log(algorithm, "3 MB", createHash(algorithm).update(data).digest("hex"));
  for (const size of [0, 1, 55, 56, 57, 63, 64, 65, 111, 112, 113, 119, 127, 128, 129, 240, MEGABYTE - 1, MEGABYTE, MEGABYTE + 1]) {
    console.log(algorithm, size, createHash(algorithm).update(data.subarray(0, size)).digest("hex"));
  }
}

// The text's own bytes, above 1 MB too.
const text = "açaí 🍧 ".repeat(120000);
console.log("text", Buffer.byteLength(text), createHash("sha256").update(text).digest("base64"), createHash("sha1").update(text, "utf8").digest("base64"));

// Pieces of every size give what one update gives; an odd address is read as well as an even one.
for (const algorithm of ALGORITHMS) {
  const pieces = createHash(algorithm);
  let start = 0;
  for (let size = 0; size < 300; size++) {
    pieces.update(data.subarray(start, start + size));
    start += size;
  }
  const half = pieces.copy();
  half.update("copy");
  console.log(algorithm, "pieces", pieces.digest("hex") === createHash(algorithm).update(data.subarray(0, start)).digest("hex"),
    half.digest("hex") === createHash(algorithm).update(data.subarray(0, start)).update("copy").digest("hex"));
}

for (const algorithm of ALGORITHMS) {
  for (const size of [0, 1, 63, 64, 65, 127, 128, 129, 1000, MEGABYTE + 1]) {
    console.log("hmac", algorithm, size, createHmac(algorithm, data.subarray(7, 7 + size)).update("message").digest("hex"));
  }
  const pieces = createHmac(algorithm, "key");
  for (let i = 0; i < 4; i++) pieces.update(data.subarray(i, i + MEGABYTE / 2));
  console.log("hmac", algorithm, "4 x 512 KB", pieces.digest("hex"));
  console.log("hmac", algorithm, "3 MB", createHmac(algorithm, "key").update(data).digest("hex"));
}

// Digests that stay open while the heap is collected: their state is not lost.
for (const algorithm of ALGORITHMS) {
  const hash = createHash(algorithm).update("before");
  const hmac = createHmac(algorithm, "key").update("before");
  let kept = 0;
  for (let i = 0; i < 40000; i++) {
    const garbage = [`${algorithm} ${i}`.repeat(20), String(i)];
    kept += garbage[0].length + garbage[1].length;
  }
  const twin = hash.copy();
  for (let i = 0; i < 2000; i++) kept += Buffer.alloc(4096, i % 256).toString("hex").length;
  hash.update("00ff10".repeat(5000), "hex").update("YWJj", "base64");
  hmac.update("00ff10".repeat(5000), "hex");
  console.log("collected", algorithm, kept, hash.digest("hex"), twin.digest("hex"), hmac.digest("hex"));
}
