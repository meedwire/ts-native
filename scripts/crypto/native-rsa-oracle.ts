/** Node's independent RSA verifier checks the fixed native signature vectors. */
import assert from "node:assert/strict";
import { constants, createPublicKey, verify, X509Certificate } from "node:crypto";
import { X509_RSA_DER_HEX } from "../../fixtures/checks/native-https/x509_vectors.ts";
import {
  RSA_3072_E3_PKCS1_HEX, RSA_3072_E3_PSS_HEX, RSA_3072_E3_SPKI_HEX,
  RSA_PKCS1_BAD_PADDING_HEX, RSA_PSS_BAD_TRAILER_HEX, RSA_PSS_SALT_0_HEX, RSA_PSS_SALT_32_HEX,
} from "../../fixtures/checks/native-https/rsa_vectors.ts";

function derEnd(bytes: Buffer, start: number): number {
  let length = bytes[start + 1]; let header = 2;
  if (length >= 128) {
    const count = length & 127; length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + bytes[start + header + i];
    header += count;
  }
  return start + header + length;
}

const der = Buffer.from(X509_RSA_DER_HEX, "hex");
const header = der[1] >= 128 ? 2 + (der[1] & 127) : 2;
const tbs = der.subarray(header, derEnd(der, header));
const certificate = new X509Certificate(der);
assert.equal(certificate.verify(certificate.publicKey), true);
const publicKey = certificate.publicKey;
function check(signatureHex: string, padding: number, saltLength: number, expected: boolean): void {
  const signature = Buffer.from(signatureHex, "hex");
  assert.equal(signature.length, 256);
  assert.equal(verify("sha256", tbs, { key: publicKey, padding, saltLength }, signature), expected);
}
check(RSA_PSS_SALT_32_HEX, constants.RSA_PKCS1_PSS_PADDING, 32, true);
check(RSA_PSS_SALT_0_HEX, constants.RSA_PKCS1_PSS_PADDING, 0, true);
check(RSA_PSS_SALT_32_HEX, constants.RSA_PKCS1_PSS_PADDING, 0, false);
check(RSA_PKCS1_BAD_PADDING_HEX, constants.RSA_PKCS1_PADDING, 32, false);
check(RSA_PSS_BAD_TRAILER_HEX, constants.RSA_PKCS1_PSS_PADDING, 32, false);
const wideKey = createPublicKey({ key: Buffer.from(RSA_3072_E3_SPKI_HEX, "hex"), type: "spki", format: "der" });
const wideMessage = Buffer.from("RSA wide modulus and exponent-three vector", "utf8");
assert.equal(wideKey.asymmetricKeyDetails?.modulusLength, 3072);
assert.equal(wideKey.asymmetricKeyDetails?.publicExponent?.toString(), "3");
assert.equal(verify("sha256", wideMessage, { key: wideKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(RSA_3072_E3_PKCS1_HEX, "hex")), true);
assert.equal(verify("sha256", wideMessage, { key: wideKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(RSA_3072_E3_PSS_HEX, "hex")), true);
console.log("RSA_NODE_ORACLE_PASS");
