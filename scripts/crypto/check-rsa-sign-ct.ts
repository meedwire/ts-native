/** Independent Node key generation and verification of native RSA-PSS signatures. */
import assert from "node:assert/strict";
import { constants, createHash, generateKeyPairSync, publicEncrypt, randomBytes, verify } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const modulusLength = Number(process.argv[2] ?? "2048");
if (modulusLength !== 2048 && modulusLength !== 4096) throw new Error("RSA_SIGN_CT_MODULUS_LENGTH");
const output = resolve("out/network-modules/rsa-sign-ct-" + modulusLength);
mkdirSync(output, { recursive: true });
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength, publicExponent: 65537 });
const { privateKey: smallKey } = generateKeyPairSync("rsa", { modulusLength: 1024, publicExponent: 65537 });
const privateDer = privateKey.export({ type: "pkcs8", format: "der" });
const publicDer = publicKey.export({ type: "spki", format: "der" });
const smallDer = smallKey.export({ type: "pkcs8", format: "der" });
if (typeof privateDer === "string" || typeof publicDer === "string" || typeof smallDer === "string") {
  throw new Error("RSA_SIGN_NODE_DER");
}
const signedInput = Buffer.concat([
  Buffer.alloc(64, 32), Buffer.from("TLS 1.3, server CertificateVerify"), Buffer.from([0]), randomBytes(32),
]);
const salt = randomBytes(32);
function mgf1(seed: Buffer, length: number): Buffer {
  const output = Buffer.alloc(length);
  for (let offset = 0, counter = 0; offset < length; offset += 32, counter++) {
    const encoded = Buffer.alloc(4);
    encoded.writeUInt32BE(counter);
    const digest = createHash("sha256").update(seed).update(encoded).digest();
    digest.copy(output, offset, 0, Math.min(32, length - offset));
  }
  return output;
}
const entry = resolve(output, "entry.ts");
writeFileSync(entry,
  'import { runRsaSignCt } from "../../../fixtures/checks/native-https/rsa_sign_ct";\n' +
  `runRsaSignCt(${JSON.stringify(privateDer.toString("hex"))}, ${JSON.stringify(publicDer.toString("hex"))}, ` +
  `${JSON.stringify(smallDer.toString("hex"))}, ${JSON.stringify(signedInput.toString("hex"))}, ` +
  `${JSON.stringify(salt.toString("hex"))});\n`);

let firstSignature = "";
for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(output, "rsa-sign-ct-" + arch);
  buildNativeNetwork(entry, executable, arch);
  const stdout = runNativeNetwork(executable, "RSA_SIGN_CT_NATIVE_PASS", arch, 240000);
  writeFileSync(executable + ".log", stdout);
  const match = /RSA_SIGN_HEX=([0-9a-f]+)/.exec(stdout);
  if (match === null) throw new Error("RSA_SIGN_MISSING_SIGNATURE " + arch);
  const signature = Buffer.from(match[1], "hex");
  assert.equal(signature.length, modulusLength / 8);
  const cost = /RSA_SIGN_CT_MS=([0-9.]+)/.exec(stdout);
  if (cost === null) throw new Error("RSA_SIGN_CT_COST_MISSING " + arch);
  assert.equal(verify("sha256", signedInput,
    { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, signature), true);
  const alteredInput = Buffer.from(signedInput);
  alteredInput[0] ^= 1;
  assert.equal(verify("sha256", alteredInput,
    { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, signature), false);
  assert.equal(verify("sha256", signedInput,
    { key: smallKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, signature), false);
  const encoded = publicEncrypt({ key: publicKey, padding: constants.RSA_NO_PADDING }, signature);
  assert.equal(encoded.length, modulusLength / 8);
  assert.equal(encoded[encoded.length - 1], 188);
  const dbLength = encoded.length - 33;
  const h = encoded.subarray(dbLength, dbLength + 32);
  const mask = mgf1(h, dbLength);
  const db = Buffer.from(encoded.subarray(0, dbLength));
  for (let i = 0; i < dbLength; i++) db[i] ^= mask[i];
  db[0] &= 127;
  for (let i = 0; i < dbLength - 33; i++) assert.equal(db[i], 0);
  assert.equal(db[dbLength - 33], 1);
  assert.deepEqual(db.subarray(dbLength - 32), salt);
  if (firstSignature.length === 0) firstSignature = match[1];
  else assert.equal(match[1], firstSignature, "native architectures must sign identical input and salt identically");
  console.log("PASS RSA-PSS-SHA256 PKCS#8 native signature verified by Node " + arch +
    " bits=" + modulusLength + " signMs=" + cost[1]);
}
console.log("RSA_SIGN_CT_NODE_ORACLE_PASS");
