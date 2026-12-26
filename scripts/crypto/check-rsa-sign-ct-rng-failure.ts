/** Fault-injected entropy dependency while retaining real kernel entropy for accepted signatures. */
import assert from "node:assert/strict";
import { constants, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const output = resolve("out/network-modules/rsa-sign-ct-rng-failure");
mkdirSync(output, { recursive: true });
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicExponent: 65537 });
const privateDer = privateKey.export({ type: "pkcs8", format: "der" });
const publicDer = publicKey.export({ type: "spki", format: "der" });
if (typeof privateDer === "string" || typeof publicDer === "string") throw new Error("RSA_SIGN_CT_NODE_DER");
const message = randomBytes(32);
const salt = randomBytes(32);
const entry = resolve(output, "entry.ts");
writeFileSync(entry,
  'import { runRsaSignCtRngFailure } from "../../../fixtures/checks/native-https/rsa_sign_ct_rng_failure";\n' +
  `runRsaSignCtRngFailure(${JSON.stringify(privateDer.toString("hex"))}, ` +
  `${JSON.stringify(publicDer.toString("hex"))}, ${JSON.stringify(message.toString("hex"))}, ` +
  `${JSON.stringify(salt.toString("hex"))});\n`);

let firstSignature = "";
for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(output, "rsa-sign-ct-rng-failure-" + arch);
  buildNativeNetwork(entry, executable, arch);
  const stdout = runNativeNetwork(executable, "RSA_SIGN_CT_RNG_FAILURE_NATIVE_PASS", arch, 120000);
  writeFileSync(executable + ".log", stdout);
  const match = /RSA_SIGN_CT_FAILURE_HEX=([0-9a-f]+)/.exec(stdout);
  if (match === null) throw new Error("RSA_SIGN_CT_FAILURE_SIGNATURE_MISSING " + arch);
  const signature = Buffer.from(match[1], "hex");
  assert.equal(signature.length, 256);
  assert.equal(verify("sha256", message,
    { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, signature), true);
  if (firstSignature.length === 0) firstSignature = match[1];
  else assert.equal(match[1], firstSignature);
  console.log("RSA_SIGN_CT_RNG_FAILURE_PASS " + arch);
}
