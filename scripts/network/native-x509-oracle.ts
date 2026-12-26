/** Independent Node oracle for the fixed DER certificates used by native X.509 tests. */
import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { X509_P256_DER_HEX, X509_RSA_DER_HEX } from "../../fixtures/checks/native-https/x509_vectors.ts";

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

for (const vector of [
  { kind: "rsa", hex: X509_RSA_DER_HEX, spki: "42901053aaa2171a1a12cf692bd9218067c4158205414a7f63d094125cc0189b" },
  { kind: "ec", hex: X509_P256_DER_HEX, spki: "b49e70aad45052cd32bb9e310540b36275619c67ab5a5cf60ebeb58853df0743" },
]) {
  const certificate = new X509Certificate(Buffer.from(vector.hex, "hex"));
  assert.equal(certificate.publicKey.asymmetricKeyType, vector.kind);
  assert.equal(Date.parse(certificate.validFrom), 1790551217000);
  assert.equal(Date.parse(certificate.validTo), 2105911217000);
  assert.match(certificate.subjectAltName ?? "", /DNS:api\.example\.test/);
  assert.match(certificate.subjectAltName ?? "", /IP Address:127\.0\.0\.1/);
  assert.equal(sha256(certificate.publicKey.export({ type: "spki", format: "der" })), vector.spki);
  assert.equal(certificate.verify(certificate.publicKey), true);
}
console.log("X509_NODE_ORACLE_PASS");
