/** A public modulus must determine CRT kernel widths even for asymmetric valid keys. */
import assert from "node:assert/strict";
import { generatePrimeSync, createPrivateKey, createPublicKey, randomBytes, verify, constants } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const source = readFileSync(resolve("packages/ts-native-compiler/src/features/tls/runtime/core/tls/rsa-sign-ct.ts"), "utf8");
assert.ok(/this\.pCount\s*=\s*publicPrimeLimbCount\(this\.modulusBits\)/.test(source),
  "p CRT work is still selected by private p bit length");
assert.ok(/this\.qCount\s*=\s*publicPrimeLimbCount\(this\.modulusBits\)/.test(source),
  "q CRT work is still selected by private q bit length");
assert.ok(/function publicPrimeLimbCount\(modulusBits: number\): number\s*\{[^}]*Math\.min\(2048, modulusBits - 1023\)/.test(source),
  "the public width must cover all accepted 1024..2048-bit factors");

function bytes(integer: bigint): Buffer {
  if (integer < 0n) throw new Error("RSA_WIDTH_NEGATIVE");
  let hex = integer.toString(16);
  if ((hex.length & 1) !== 0) hex = "0" + hex;
  const value = Buffer.from(hex, "hex");
  return value[0] >= 128 ? Buffer.concat([Buffer.from([0]), value]) : value;
}
function length(count: number): Buffer {
  if (count < 128) return Buffer.from([count]);
  if (count < 256) return Buffer.from([129, count]);
  if (count < 65536) return Buffer.from([130, count >>> 8, count & 255]);
  throw new Error("RSA_WIDTH_DER_LENGTH");
}
function field(tag: number, payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), length(payload.length), payload]);
}
function sequence(...fields: Buffer[]): Buffer { return field(48, Buffer.concat(fields)); }
function integer(value: bigint): Buffer { return field(2, bytes(value)); }
function inverse(value: bigint, modulus: bigint): bigint {
  let a = value; let b = modulus; let x = 1n; let y = 0n;
  while (b !== 0n) {
    const quotient = a / b;
    [a, b] = [b, a - quotient * b];
    [x, y] = [y, x - quotient * y];
  }
  if (a !== 1n) throw new Error("RSA_WIDTH_NON_INVERTIBLE");
  return ((x % modulus) + modulus) % modulus;
}
function keyWithAsymmetricPrimes(): Buffer {
  const e = 65537n;
  for (let attempt = 0; attempt < 64; attempt++) {
    const p = generatePrimeSync(1025, { bigint: true });
    const q = generatePrimeSync(1024, { bigint: true });
    const n = p * q;
    if (n.toString(2).length !== 2049 || (p - 1n) % e === 0n || (q - 1n) % e === 0n) continue;
    const d = inverse(e, (p - 1n) * (q - 1n));
    const rsa = sequence(integer(0n), integer(n), integer(e), integer(d), integer(p), integer(q),
      integer(d % (p - 1n)), integer(d % (q - 1n)), integer(inverse(q, p)));
    const algorithm = sequence(field(6, Buffer.from("2a864886f70d010101", "hex")), field(5, Buffer.alloc(0)));
    return sequence(integer(0n), algorithm, field(4, rsa));
  }
  throw new Error("RSA_WIDTH_KEY_GENERATION");
}

const output = resolve("out/network-modules/rsa-private-width");
mkdirSync(output, { recursive: true });
const privateDer = keyWithAsymmetricPrimes();
const privateKey = createPrivateKey({ key: privateDer, format: "der", type: "pkcs8" });
const publicKey = createPublicKey(privateKey);
const message = randomBytes(96);
const salt = randomBytes(32);
const entry = resolve(output, "entry.ts");
writeFileSync(entry, 'import { runRsaPrivateWidth } from "../../../fixtures/checks/native-https/rsa_private_width";\n' +
  `runRsaPrivateWidth(${JSON.stringify(privateDer.toString("hex"))}, ` +
  `${JSON.stringify(message.toString("hex"))}, ${JSON.stringify(salt.toString("hex"))});\n`);
for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(output, "rsa-private-width-" + arch);
  buildNativeNetwork(entry, executable, arch);
  const stdout = runNativeNetwork(executable, "RSA_PRIVATE_WIDTH_NATIVE_PASS", arch, 240000);
  writeFileSync(executable + ".log", stdout);
  const signature = /RSA_WIDTH_SIGNATURE=([0-9a-f]+)/.exec(stdout);
  assert.ok(signature);
  assert.equal(verify("sha256", message,
    { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 },
    Buffer.from(signature[1], "hex")), true);
  console.log("RSA_PRIVATE_WIDTH_PASS " + arch);
}
