/**
 * native:crypto kernels against independent oracles on both Darwin
 * architectures: Node's AES (ECB/CTR) for the cipher, and JS references for
 * the GHASH and SHA-256 compression functions, themselves checked first
 * against Node's GCM tag and SHA-256 digest. Lengths sweep the block
 * boundaries (0..80, then 4 KiB + tails), counters include the 2^32 wrap, a
 * guard byte catches CTR writes past the end, and the block cipher also runs
 * with input and output aliased.
 */
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

function toBig(block: Uint8Array): bigint { return BigInt("0x" + (hex(block) || "0")); }
function fromBig(value: bigint): Buffer { return Buffer.from(value.toString(16).padStart(32, "0"), "hex"); }

/** NIST SP 800-38D Algorithm 1, bit by bit. */
function gfMultiply(x: bigint, y: bigint): bigint {
  let z = 0n;
  let v = y;
  for (let i = 127n; i >= 0n; i--) {
    if ((x >> i) & 1n) z ^= v;
    v = v & 1n ? (v >> 1n) ^ (0xe1n << 120n) : v >> 1n;
  }
  return z;
}

function ghashReference(h: Buffer, acc: Buffer, data: Buffer): Buffer {
  const key = toBig(h);
  let state = toBig(acc);
  for (let start = 0; start < data.length; start += 16) {
    const block = Buffer.alloc(16);
    data.copy(block, 0, start, Math.min(start + 16, data.length));
    state = gfMultiply(state ^ toBig(block), key);
  }
  return fromBig(state);
}

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const IV = Buffer.from("6a09e667bb67ae853c6ef372a54ff53a510e527f9b05688c1f83d9ab5be0cd19", "hex");

/** FIPS 180-4 compression of whole 64-byte blocks into a big-endian state. */
function sha256Reference(state: Buffer, data: Buffer): Buffer {
  const h = Array.from({ length: 8 }, (_, i) => state.readUInt32BE(i * 4));
  const rotate = (x: number, n: number): number => (x >>> n) | (x << (32 - n));
  for (let start = 0; start < data.length; start += 64) {
    const w: number[] = [];
    for (let t = 0; t < 16; t++) w.push(data.readUInt32BE(start + t * 4));
    for (let t = 16; t < 64; t++) {
      const s0 = rotate(w[t - 15]!, 7) ^ rotate(w[t - 15]!, 18) ^ (w[t - 15]! >>> 3);
      const s1 = rotate(w[t - 2]!, 17) ^ rotate(w[t - 2]!, 19) ^ (w[t - 2]! >>> 10);
      w.push((w[t - 16]! + s0 + w[t - 7]! + s1) >>> 0);
    }
    let [a, b, c, d, e, f, g, hh] = h as [number, number, number, number, number, number, number, number];
    for (let t = 0; t < 64; t++) {
      const t1 = (hh + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + K[t]! + w[t]!) >>> 0;
      const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((value, i) => { h[i] = (h[i]! + value) >>> 0; });
  }
  const out = Buffer.alloc(32);
  h.forEach((value, i) => out.writeUInt32BE(value, i * 4));
  return out;
}

// The references are only oracles once they agree with Node itself.
for (const length of [0, 1, 15, 16, 17, 60, 64, 100]) {
  const key = randomBytes(16);
  const nonce = randomBytes(12);
  const aad = randomBytes(length % 23);
  const plain = randomBytes(length);
  const gcm = createCipheriv("aes-128-gcm", key, nonce).setAAD(aad);
  const cipher = Buffer.concat([gcm.update(plain), gcm.final()]);
  const ecb = createCipheriv("aes-128-ecb", key, null).setAutoPadding(false);
  const h = ecb.update(Buffer.alloc(16));
  const lengths = Buffer.alloc(16);
  lengths.writeUInt32BE(aad.length * 8, 4);
  lengths.writeUInt32BE(cipher.length * 8, 12);
  let s = ghashReference(h, Buffer.alloc(16), aad);
  s = ghashReference(h, s, cipher);
  s = ghashReference(h, s, lengths);
  const j0 = Buffer.concat([nonce, Buffer.from([0, 0, 0, 1])]);
  const tag = Buffer.from(ecb.update(j0).map((byte, i) => byte ^ s[i]!));
  assert.equal(hex(tag), hex(gcm.getAuthTag()), "GHASH reference vs Node GCM");
}
for (const length of [0, 3, 55, 56, 64, 119, 200]) {
  const message = randomBytes(length);
  const padded = Buffer.concat([message, Buffer.from([0x80]), Buffer.alloc((119 - length % 64) % 64)]);
  const bits = Buffer.alloc(8);
  bits.writeBigUInt64BE(BigInt(length * 8));
  const whole = Buffer.concat([padded, bits]);
  assert.equal(whole.length % 64, 0);
  assert.equal(hex(sha256Reference(IV, whole)), createHash("sha256").update(message).digest("hex"),
    "SHA-256 reference vs Node");
}

type Expectation = { line: string; what: string };
const calls: string[] = [];
const expected: Expectation[] = [];
const lengths = [...Array.from({ length: 81 }, (_, i) => i), 255, 256, 257, 4096, 4097, 4111, 4112, 16384];

for (let sample = 0; sample < 6; sample++) {
  const key = randomBytes(16);
  calls.push(`runExpand("${hex(key)}");`);
  const schedule: Buffer[] = [];
  // Node has no key-schedule API; the FIPS-197 expansion is short enough to restate.
  const sbox = sboxTable();
  const words: number[] = [];
  for (let i = 0; i < 4; i++) words.push(key.readUInt32BE(i * 4));
  let rcon = 1;
  for (let i = 4; i < 44; i++) {
    let temp = words[i - 1]!;
    if (i % 4 === 0) {
      temp = ((temp << 8) | (temp >>> 24)) >>> 0;
      temp = ((sbox[temp >>> 24]! << 24) | (sbox[(temp >>> 16) & 255]! << 16) | (sbox[(temp >>> 8) & 255]! << 8) |
        sbox[temp & 255]!) >>> 0;
      temp = (temp ^ (rcon << 24)) >>> 0;
      rcon = ((rcon << 1) ^ (rcon & 0x80 ? 0x11b : 0)) & 0xff;
    }
    words.push((words[i - 4]! ^ temp) >>> 0);
  }
  for (const word of words) { const b = Buffer.alloc(4); b.writeUInt32BE(word); schedule.push(b); }
  expected.push({ line: "EXPAND " + hex(Buffer.concat(schedule)), what: "expand " + sample });

  const block = randomBytes(16);
  const ecb = createCipheriv("aes-128-ecb", key, null).setAutoPadding(false);
  const blockOut = hex(ecb.update(block));
  calls.push(`runBlock("${hex(key)}", "${hex(block)}", false);`);
  expected.push({ line: "BLOCK " + blockOut, what: "block " + sample });
  calls.push(`runBlock("${hex(key)}", "${hex(block)}", true);`);
  expected.push({ line: "BLOCK " + blockOut, what: "block in place " + sample });
}

for (const length of lengths) {
  const key = randomBytes(16);
  // Every fourth case starts just below 2^32 so the wrap is exercised mid-call.
  const counter = Buffer.concat([randomBytes(12), Buffer.alloc(4)]);
  const start = length % 4 === 0 ? 0xffffffff - 2 : randomBytes(4).readUInt32BE();
  counter.writeUInt32BE(start, 12);
  const input = randomBytes(length);
  const blocks = Math.ceil(length / 16);
  const keystream: Buffer[] = [];
  const ecb = createCipheriv("aes-128-ecb", key, null).setAutoPadding(false);
  for (let i = 0; i < blocks; i++) {
    const block = Buffer.from(counter);
    block.writeUInt32BE((start + i) >>> 0, 12);
    keystream.push(ecb.update(block));
  }
  const stream = Buffer.concat(keystream);
  const output = Buffer.from(input.map((byte, i) => byte ^ stream[i]!));
  const after = Buffer.from(counter);
  after.writeUInt32BE((start + blocks) >>> 0, 12);
  calls.push(`runCtr("${hex(key)}", "${hex(counter)}", "${hex(input)}");`);
  expected.push({ line: `CTR ${hex(output)} ${hex(after)} guard=165`, what: "ctr length=" + length });

  const h = randomBytes(16);
  const acc = randomBytes(16);
  calls.push(`runGhash("${hex(h)}", "${hex(acc)}", "${hex(input)}");`);
  expected.push({ line: "GHASH " + hex(ghashReference(h, acc, input)), what: "ghash length=" + length });
}

const shaCases: { state: Buffer; data: Buffer }[] = [];
for (const blocks of [0, 1, 2, 3, 17, 64]) {
  shaCases.push({ state: blocks % 2 === 0 ? IV : randomBytes(32), data: randomBytes(blocks * 64) });
}

function sboxTable(): number[] {
  // S(x) = affine(x^-1) over GF(2^8), computed rather than transcribed.
  const box: number[] = [];
  for (let x = 0; x < 256; x++) {
    let inverse = 0;
    for (let y = 1; y < 256 && x !== 0; y++) {
      let product = 0;
      let a = x;
      let b = y;
      while (b) { if (b & 1) product ^= a; a = (a << 1) ^ (a & 0x80 ? 0x11b : 0); b >>= 1; }
      if (product === 1) { inverse = y; break; }
    }
    let s = inverse;
    for (let i = 1; i <= 4; i++) s ^= ((inverse << i) | (inverse >>> (8 - i))) & 0xff;
    box.push(s ^ 0x63);
  }
  return box;
}

const output = resolve("out/network-modules/crypto-kernels");
mkdirSync(output, { recursive: true });

for (const arch of ["arm64", "x86_64"] satisfies NativeNetworkArch[]) {
  const shaExpected = arch === "arm64";
  const entry = resolve(output, "entry-" + arch + ".ts");
  const shaCalls = shaExpected ? shaCases.map((c) => `runSha256("${hex(c.state)}", "${hex(c.data)}");`) : [];
  writeFileSync(entry, 'import { reportCapabilities, runBlock, runCtr, runExpand, runGhash, runSha256 } from ' +
    '"../../../fixtures/checks/native-crypto/kernels_differential";\n' +
    'import { console } from "native:console";\n' +
    ["reportCapabilities();", ...calls, ...shaCalls, 'console.log("NATIVE_CRYPTO_DIFFERENTIAL_DONE");'].join("\n") + "\n");
  const executable = resolve(output, "kernels-" + arch);
  buildNativeNetwork(entry, executable, arch);
  const lines = runNativeNetwork(executable, "NATIVE_CRYPTO_DIFFERENTIAL_DONE", arch, 120000).trim().split("\n");
  // Every Apple arm64 CPU has both; Rosetta's x86_64 has AES-NI + PCLMULQDQ but no SHA extensions.
  assert.equal(lines[0], `CAPS aes=true sha256=${shaExpected}`, arch);
  const all = [...expected, ...(shaExpected ? shaCases.map((c, i) =>
    ({ line: "SHA256 " + hex(sha256Reference(c.state, c.data)), what: "sha256 case " + i })) : [])];
  assert.equal(lines.length, all.length + 2, arch + " output shape");
  all.forEach((expectation, index) => assert.equal(lines[index + 1], expectation.line, arch + " " + expectation.what));
  console.log(`NATIVE_CRYPTO_KERNELS_PASS arch=${arch} cases=${all.length}`);
}
