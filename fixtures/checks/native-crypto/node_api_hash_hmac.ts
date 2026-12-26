// native:crypto's Node API: createHash (md5/sha1/sha256/sha384/sha512 and their
// SHA256 / RSA-SHA256 spellings, across block boundaries, copy()), createHmac
// (short and long keys), digest encodings, the errors' codes and messages,
// randomBytes / randomUUID / randomInt shapes, timingSafeEqual. Checked against Node.
import { console } from "native:console";
import { Buffer } from "native:buffer";
import crypto, { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "native:crypto";
import "native:string";

function errorLine(run: () => void): string {
  try {
    run();
    return "no error";
  } catch (error) {
    if (!(error instanceof Error)) return "thrown non-error";
    const e = error as Error & { code?: string };
    return e.name + " " + e.code + ": " + e.message;
  }
}

const inputs = ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(64), "a".repeat(111), "a".repeat(112), "a".repeat(200), "héllo wörld"];
for (const algorithm of ["md5", "sha1", "sha256", "sha384", "sha512"]) {
  for (let i = 0; i < inputs.length; i++) {
    console.log(algorithm, i, createHash(algorithm).update(inputs[i]).digest("hex"));
  }
}

// Incremental updates equal one update; copy() keeps the state.
const pieces = createHash("sha512").update("hello ").update(Buffer.from("world"));
const twin = pieces.copy();
console.log(pieces.digest("base64"));
console.log(twin.update("!").digest("hex"));
console.log(createHash("SHA256").update("x").digest("hex") === createHash("RSA-SHA256").update("x").digest("hex"));
console.log(createHash("sha1").update("68656c6c6f", "hex").digest("hex"));
const raw = createHash("md5").update("abc").digest();
console.log(Buffer.isBuffer(raw), raw.length, raw.toString("hex"));
console.log(Buffer.isBuffer(createHash("md5").update("abc").digest("nonsense")));
console.log(createHash("sha256").update("abc").digest("base64url"));
console.log(crypto.createHash("sha1").update("default export").digest("hex"));

// HMAC: RFC 2202 / 4231 style keys (short, block-sized, longer than a block).
for (const algorithm of ["md5", "sha1", "sha256", "sha384", "sha512"]) {
  for (const key of ["key", "k".repeat(64), "k".repeat(129)]) {
    console.log("hmac", algorithm, key.length,
      createHmac(algorithm, key).update("The quick brown fox jumps over the lazy dog").digest("hex"));
  }
}
const mac = createHmac("sha256", Buffer.from([1, 2, 3]));
console.log(mac.update("data").digest("hex"));
console.log("[" + mac.digest("hex") + "]");

// Errors.
const finished = createHash("sha256");
finished.digest();
console.log(errorLine(() => { finished.update("again"); }));
console.log(errorLine(() => { finished.digest(); }));
console.log(errorLine(() => { createHash("foo"); }));
console.log(errorLine(() => { createHmac("foo", "key"); }));
console.log(errorLine(() => { timingSafeEqual(Buffer.from("ab"), Buffer.from("abc")); }));

// Random values: only their shapes are deterministic.
const sixteen = randomBytes(16);
console.log(Buffer.isBuffer(sixteen), sixteen.length, randomBytes(0).length);
console.log(errorLine(() => { randomBytes(-1); }));
const uuid = randomUUID();
console.log(uuid.length, uuid.charAt(14), "89ab".indexOf(uuid.charAt(19)) >= 0, uuid.split("-").map((part: string): number => part.length).join(","));
let inRange = true;
for (let i = 0; i < 200; i++) {
  const value = randomInt(3, 7);
  if (value < 3 || value >= 7 || Math.floor(value) !== value) inRange = false;
}
console.log(inRange, randomInt(1) === 0);
console.log(timingSafeEqual(Buffer.from("same"), Buffer.from("same")), timingSafeEqual(Buffer.from("same"), Buffer.from("sane")));
randomBytes(8, (error: Error | null, buffer: Buffer): void => {
  console.log("async", error, buffer.length);
});
console.log("sync done");
