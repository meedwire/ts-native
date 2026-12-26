/** Independent Node/OpenSSL oracle for the fixed RSA certificate-chain vectors. */
import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  TLS13_CHAIN_INTERMEDIATE_BADCA_DER_HEX, TLS13_CHAIN_INTERMEDIATE_BADKU_DER_HEX,
  TLS13_CHAIN_INTERMEDIATE_DER_HEX, TLS13_CHAIN_LEAF_BADKU_DER_HEX,
  TLS13_CHAIN_LEAF_CLIENTAUTH_DER_HEX, TLS13_CHAIN_LEAF_DER_HEX,
  TLS13_CHAIN_LEAF_PSS_DER_HEX, TLS13_CHAIN_LEAF_PSS_SALT20_DER_HEX, TLS13_CHAIN_LEAF_SHA384_DER_HEX,
  TLS13_CHAIN_ROOT_DER_HEX, TLS13_CHAIN_ROOT_PATH0_DER_HEX,
} from "../../fixtures/checks/native-https/tls13_trust_chain_vectors.ts";

const output = resolve("out/native-trust-chain/oracle");
mkdirSync(output, { recursive: true });
function certificate(hex: string): X509Certificate { return new X509Certificate(Buffer.from(hex, "hex")); }
function pem(hex: string, name: string): string {
  const text = Buffer.from(hex, "hex").toString("base64");
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += 64) lines.push(text.slice(i, i + 64));
  const path = resolve(output, name + ".pem");
  writeFileSync(path, "-----BEGIN CERTIFICATE-----\n" + lines.join("\n") + "\n-----END CERTIFICATE-----\n");
  return path;
}
const root = certificate(TLS13_CHAIN_ROOT_DER_HEX);
const intermediate = certificate(TLS13_CHAIN_INTERMEDIATE_DER_HEX);
const leaf = certificate(TLS13_CHAIN_LEAF_DER_HEX);
const pssLeaf = certificate(TLS13_CHAIN_LEAF_PSS_DER_HEX);
assert.equal(intermediate.verify(root.publicKey), true);
assert.equal(leaf.verify(intermediate.publicKey), true);
assert.equal(pssLeaf.verify(intermediate.publicKey), true);
assert.equal(leaf.checkHost("api.chain.test"), "api.chain.test");
assert.equal(leaf.checkHost("wrong.chain.test"), undefined);
const rootPath = pem(TLS13_CHAIN_ROOT_DER_HEX, "root");
const intermediatePath = pem(TLS13_CHAIN_INTERMEDIATE_DER_HEX, "intermediate");
const leafPath = pem(TLS13_CHAIN_LEAF_DER_HEX, "leaf");
const pssPath = pem(TLS13_CHAIN_LEAF_PSS_DER_HEX, "leaf-pss");
const rootPath0 = pem(TLS13_CHAIN_ROOT_PATH0_DER_HEX, "root-path0");
const intermediateBadCa = pem(TLS13_CHAIN_INTERMEDIATE_BADCA_DER_HEX, "intermediate-badca");
const intermediateBadKu = pem(TLS13_CHAIN_INTERMEDIATE_BADKU_DER_HEX, "intermediate-badku");
const leafClientAuth = pem(TLS13_CHAIN_LEAF_CLIENTAUTH_DER_HEX, "leaf-clientauth");
const leafBadKu = pem(TLS13_CHAIN_LEAF_BADKU_DER_HEX, "leaf-badku");
const attime = String(Math.floor(Date.parse(leaf.validFrom) / 1000) + 1);
function verifyChain(rootFile: string, intermediateFile: string, leafFile: string, hostname: string, expected: boolean): void {
  const result = spawnSync("openssl", [
    "verify", "-purpose", "sslserver", "-verify_hostname", hostname, "-attime", attime,
    "-CAfile", rootFile, "-untrusted", intermediateFile, leafFile,
  ], { encoding: "utf8", timeout: 30000, maxBuffer: 1048576 });
  if (result.error) throw result.error;
  assert.equal(result.status === 0, expected, result.stdout + result.stderr);
}
verifyChain(rootPath, intermediatePath, leafPath, "api.chain.test", true);
verifyChain(rootPath, intermediatePath, pssPath, "api.chain.test", true);
const partial = spawnSync("openssl", [
  "verify", "-partial_chain", "-purpose", "sslserver", "-verify_hostname", "api.chain.test",
  "-attime", attime, "-CAfile", intermediatePath, leafPath,
], { encoding: "utf8", timeout: 30000, maxBuffer: 1048576 });
if (partial.error) throw partial.error;
assert.equal(partial.status, 0, partial.stdout + partial.stderr);
verifyChain(rootPath0, intermediatePath, leafPath, "api.chain.test", false);
verifyChain(rootPath, intermediateBadCa, leafPath, "api.chain.test", false);
verifyChain(rootPath, intermediateBadKu, leafPath, "api.chain.test", false);
verifyChain(rootPath, intermediatePath, leafClientAuth, "api.chain.test", false);
verifyChain(rootPath, intermediatePath, leafBadKu, "api.chain.test", false);
verifyChain(rootPath, intermediatePath, leafPath, "wrong.chain.test", false);
// The SHA-384 signature is cryptographically valid, but outside our SHA-256 profile.
assert.equal(certificate(TLS13_CHAIN_LEAF_SHA384_DER_HEX).verify(intermediate.publicKey), true);
assert.equal(certificate(TLS13_CHAIN_LEAF_PSS_SALT20_DER_HEX).verify(intermediate.publicKey), true);
console.log("TLS13_TRUST_CHAIN_ORACLE_PASS");
