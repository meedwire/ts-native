/** Differential Node ECDSA oracle and native ARM64/x86_64 verification gate. */
import assert from "node:assert/strict";
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork } from "../network/native-network-build";

const output = resolve("out/native-ecdsa-p256");
mkdirSync(output, { recursive: true });
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const message = Buffer.from("ts-native P-256 verifier differential vector", "utf8");
const signatures = new Map<string, Buffer>();
for (let attempt = 0; attempt < 128 && signatures.size < 4; attempt++) {
  const signature = sign("sha256", message, { key: privateKey, dsaEncoding: "der" });
  const rLength = signature[3];
  const sLength = signature[5 + rLength];
  const form = `${rLength === 33 ? 1 : 0}${sLength === 33 ? 1 : 0}`;
  if (signatures.has(form)) continue;
  assert.equal(verify("sha256", message, publicKey, signature), true);
  assert.equal(verify("sha256", Buffer.concat([message, Buffer.from("!")]), publicKey, signature), false);
  const altered = Buffer.from(signature);
  altered[altered.length - 1] ^= 1;
  assert.equal(verify("sha256", message, publicKey, altered), false);
  signatures.set(form, signature);
}
assert.equal(signatures.size, 4, "Expected DER signature variants with and without sign padding");
writeFileSync(resolve(output, "node-oracle.log"), "P256_NODE_ORACLE_PASS\n");

const entry = resolve(output, "entry.ts");
let source = `import { runEcdsaP256Vectors, runEcdsaP256CorpusVector, rejectEcdsaP256CorpusVector } from "../../fixtures/checks/native-https/ecdsa_p256_verify";\n`;
const spki = publicKey.export({ type: "spki", format: "der" });
for (const signature of signatures.values()) {
  source += `runEcdsaP256Vectors("${spki.toString("hex")}", "${signature.toString("hex")}");\n`;
}
const field = BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff");
const order = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
const gx = Buffer.from("6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296", "hex");
const gyValue = BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5");
function integerBuffer(value: bigint): Buffer {
  return Buffer.from(value.toString(16).padStart(64, "0"), "hex");
}
for (const [scalar, y] of [[1n, gyValue], [order - 1n, field - gyValue]]) {
  const specialPrivate = createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC", crv: "P-256", x: gx.toString("base64url"),
      y: integerBuffer(y).toString("base64url"),
      d: integerBuffer(scalar).toString("base64url"),
    },
  });
  const specialPublic = createPublicKey(specialPrivate);
  const specialSignature = sign("sha256", message, { key: specialPrivate, dsaEncoding: "der" });
  assert.equal(verify("sha256", message, specialPublic, specialSignature), true);
  const specialSpki = specialPublic.export({ type: "spki", format: "der" });
  source += `runEcdsaP256Vectors("${specialSpki.toString("hex")}", "${specialSignature.toString("hex")}");\n`;
}

const corpusKeys = Array.from({ length: 4 }, () => generateKeyPairSync("ec", { namedCurve: "prime256v1" }));
const corpusMessages: Buffer[] = [];
for (let keyIndex = 0; keyIndex < corpusKeys.length; keyIndex++) {
  const pair = corpusKeys[keyIndex];
  const spkiHex = pair.publicKey.export({ type: "spki", format: "der" }).toString("hex");
  for (let messageIndex = 0; messageIndex < 2; messageIndex++) {
    const text = `ts-native P-256 independent key ${keyIndex}, message ${messageIndex}`;
    const corpusMessage = Buffer.from(text, "utf8");
    const corpusSignature = sign("sha256", corpusMessage, { key: pair.privateKey, dsaEncoding: "der" });
    assert.equal(verify("sha256", corpusMessage, pair.publicKey, corpusSignature), true);
    source += `runEcdsaP256CorpusVector("${spkiHex}", "${corpusMessage.toString("hex")}", "${corpusSignature.toString("hex")}");\n`;
    if (messageIndex === 0) corpusMessages.push(corpusMessage);
  }
}

// A valid signature from another key must not authenticate the same message.
for (let index = 0; index < corpusKeys.length; index++) {
  const target = corpusKeys[index];
  const other = corpusKeys[(index + 1) % corpusKeys.length];
  const corpusMessage = corpusMessages[index];
  const wrongKeySignature = sign("sha256", corpusMessage, { key: other.privateKey, dsaEncoding: "der" });
  assert.equal(verify("sha256", corpusMessage, other.publicKey, wrongKeySignature), true);
  assert.equal(verify("sha256", corpusMessage, target.publicKey, wrongKeySignature), false);
  const spkiHex = target.publicKey.export({ type: "spki", format: "der" }).toString("hex");
  source += `rejectEcdsaP256CorpusVector("${spkiHex}", "${corpusMessage.toString("hex")}", "${wrongKeySignature.toString("hex")}");\n`;
}

function derInteger(value: bigint): Buffer {
  assert.ok(value > 0n && value < order);
  let hex = value.toString(16);
  if (hex.length % 2 !== 0) hex = "0" + hex;
  let bytes = Buffer.from(hex, "hex");
  if ((bytes[0] & 128) !== 0) bytes = Buffer.concat([Buffer.from([0]), bytes]);
  return Buffer.concat([Buffer.from([2, bytes.length]), bytes]);
}
function derSignature(r: bigint, s: bigint): Buffer {
  const integers = Buffer.concat([derInteger(r), derInteger(s)]);
  return Buffer.concat([Buffer.from([48, integers.length]), integers]);
}
const boundaryKey = corpusKeys[0].publicKey;
const boundaryMessage = corpusMessages[0];
const boundarySpkiHex = boundaryKey.export({ type: "spki", format: "der" }).toString("hex");
for (const [r, s] of [[1n, order - 1n], [order - 1n, 1n], [order - 2n, 2n], [2n, order - 2n]]) {
  const boundary = derSignature(r, s);
  assert.equal(verify("sha256", boundaryMessage, boundaryKey, boundary), false);
  source += `rejectEcdsaP256CorpusVector("${boundarySpkiHex}", "${boundaryMessage.toString("hex")}", "${boundary.toString("hex")}");\n`;
}
writeFileSync(resolve(output, "node-oracle.log"),
  "P256_NODE_ORACLE_PASS base=6 independent=8 cross-key=4 canonical-boundary=4\n");
writeFileSync(entry, source);
const arches: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of arches) {
  const executable = resolve(output, `ecdsa-p256-${arch}`);
  buildNativeNetwork(entry, executable, arch);
  const start = Date.now();
  const result = runNativeNetwork(executable, "P256_VERIFY_NATIVE_PASS", arch, 120000);
  const elapsedMs = Date.now() - start;
  writeFileSync(executable + ".log", result + `elapsed_ms=${elapsedMs}\n`);
  console.log(`${arch}: ${result.trim()} elapsed_ms=${elapsedMs}`);
}
