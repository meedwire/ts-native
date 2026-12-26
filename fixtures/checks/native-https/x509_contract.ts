import { console } from "native:console";
import "native:string";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { fromHex, setByte, sha256, wipe } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { parseX509Certificate, matchesX509Hostname, x509ValidAt } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/x509";
import { X509_RSA_DER_HEX, X509_P256_DER_HEX } from "./x509_vectors";

function requireValue(ok: boolean, name: string): void { if (!ok) throw new Error("X509_TEST_" + name); }
function requireSha256(bytes: Bytes, expectedHex: string, name: string): void {
  const actual = sha256(bytes);
  const expected = fromHex(expectedHex);
  try {
    let equal = actual.length === expected.length;
    for (let i = 0; i < actual.length && equal; i++) if (actual.at(i) !== expected.at(i)) equal = false;
    requireValue(equal, name);
  } finally { wipe(actual); wipe(expected); }
}
function rejects(bytes: Bytes, name: string): void {
  let rejected = false;
  try {
    const result = parseX509Certificate(bytes);
    result.close();
  } catch (error) { rejected = true; }
  finally { wipe(bytes); }
  requireValue(rejected, name);
}
function changed(hex: string, needle: string, replacement: number, byteOffset: number = 0): Bytes {
  const pos = hex.indexOf(needle);
  requireValue(pos >= 0, "VECTOR_PATTERN");
  const der = fromHex(hex);
  setByte(der, pos / 2 + byteOffset, replacement);
  return der;
}

export function runX509Contract(): void {
  const rsaBytes = fromHex(X509_RSA_DER_HEX);
  const rsa = parseX509Certificate(rsaBytes);
  wipe(rsaBytes); // Parsed certificate owns exactly one private DER copy.
  try {
    requireValue(rsa.keyType === "rsa" && rsa.dnsNames.length === 2 && rsa.ipAddresses.length === 2, "RSA_FIELDS");
    requireValue(!rsa.isCa && rsa.keyUsage !== -1 && rsa.ekuServerAuth, "RSA_EXTENSIONS");
    requireValue(rsa.notBeforeMs === 1790551217000 && rsa.notAfterMs === 2105911217000, "VALIDITY_DECODE");
    requireValue(x509ValidAt(rsa, rsa.notBeforeMs - 1) === false, "BEFORE");
    requireValue(x509ValidAt(rsa, rsa.notBeforeMs) && x509ValidAt(rsa, rsa.notAfterMs), "INCLUSIVE_BOUNDS");
    requireValue(x509ValidAt(rsa, rsa.notAfterMs + 1) === false, "AFTER");
    requireValue(matchesX509Hostname(rsa, "API.EXAMPLE.TEST"), "DNS_CASE");
    requireValue(matchesX509Hostname(rsa, "a.example.test"), "DNS_WILDCARD");
    requireValue(!matchesX509Hostname(rsa, "example.test") && !matchesX509Hostname(rsa, "a.b.example.test"), "DNS_WILDCARD_DEPTH");
    requireValue(!matchesX509Hostname(rsa, "wrong.example") && !matchesX509Hostname(rsa, "api.example.test.evil"), "NO_CN_OR_SUFFIX");
    requireValue(matchesX509Hostname(rsa, "127.0.0.1") && matchesX509Hostname(rsa, "[2001:db8::1]"), "IP_MATCH");
    requireValue(!matchesX509Hostname(rsa, "127.000.0.1") && !matchesX509Hostname(rsa, "127.0.0.2") && !matchesX509Hostname(rsa, "2001:db8::2"), "IP_MISMATCH");
    requireValue(!matchesX509Hostname(rsa, "2001::db8::1") && !matchesX509Hostname(rsa, "2001:db8:0:0:0:0:0:1:0"), "IP_INVALID");
    const tbs = rsa.tbsDer(); const spki = rsa.spkiDer(); const key = rsa.publicKeyBits();
    const signature = rsa.signatureBytes(); const signatureAlgorithm = rsa.signatureAlgorithmOid();
    const issuer = rsa.issuerDer(); const subject = rsa.subjectDer();
    try {
      requireValue(tbs.length > 500 && spki.length > 250 && key.length > 250 && signature.length === 256, "EXACT_SLICES");
      requireValue(signatureAlgorithm.length === 9 && signatureAlgorithm.at(8) === 11, "RSA_SIGNATURE_OID");
      requireValue(issuer.length > 0 && subject.length > 0, "NAMES");
      requireSha256(tbs, "5b3ac85f592375775bb9cfb42435deaf2fdaf2fbb767e6ae1ca1dc908ae4b64e", "RSA_TBS_SLICE");
      requireSha256(spki, "42901053aaa2171a1a12cf692bd9218067c4158205414a7f63d094125cc0189b", "RSA_SPKI_SLICE");
      requireSha256(signature, "d0c0cf5717b3851189c1f6e4621829322b34472d4896eaae9558f40655538f93", "RSA_SIGNATURE_SLICE");
    } finally { wipe(tbs); wipe(spki); wipe(key); wipe(signature); wipe(signatureAlgorithm); wipe(issuer); wipe(subject); }
  } finally { rsa.close(); }
  requireValue(!matchesX509Hostname(rsa, "api.example.test") && !x509ValidAt(rsa, 1900000000000), "CLOSED");

  const ecBytes = fromHex(X509_P256_DER_HEX);
  const ec = parseX509Certificate(ecBytes); wipe(ecBytes);
  try {
    requireValue(ec.keyType === "ec-p256" && matchesX509Hostname(ec, "api.example.test"), "EC_FIELDS");
    const key = ec.publicKeyBits(); const oid = ec.signatureAlgorithmOid();
    const tbs = ec.tbsDer(); const spki = ec.spkiDer(); const signature = ec.signatureBytes();
    try {
      requireValue(key.length === 65 && key.at(0) === 4 && oid.length === 8, "EC_SPKI");
      requireSha256(tbs, "7238e225613f72bbc9e9b9d5e7c2e4b013a44c1e0ebbef592bc803f0b55404fd", "EC_TBS_SLICE");
      requireSha256(spki, "b49e70aad45052cd32bb9e310540b36275619c67ab5a5cf60ebeb58853df0743", "EC_SPKI_SLICE");
      requireSha256(signature, "6678652a9c496bc01eebe2b19c8c7ced978dcf5cb9cafc6aba49999e7aa216a0", "EC_SIGNATURE_SLICE");
    } finally { wipe(key); wipe(oid); wipe(tbs); wipe(spki); wipe(signature); }
  } finally { ec.close(); }

  rejects(fromHex(X509_RSA_DER_HEX.slice(0, X509_RSA_DER_HEX.length - 2)), "TRUNCATED");
  const trailing = fromHex(X509_RSA_DER_HEX); trailing.push(0); rejects(trailing, "TRAILING");
  const indefinite = fromHex(X509_RSA_DER_HEX); setByte(indefinite, 1, 128); rejects(indefinite, "INDEFINITE");
  const overlong = fromHex(X509_RSA_DER_HEX); setByte(overlong, 2, 0); rejects(overlong, "OVERLONG");
  const wrongTag = fromHex(X509_RSA_DER_HEX); setByte(wrongTag, 0, 49); rejects(wrongTag, "WRONG_TAG");
  rejects(changed(X509_RSA_DER_HEX, "6170692e6578616d706c652e74657374", 0), "NUL_SAN");
  rejects(changed(X509_RSA_DER_HEX, "87047f000001", 3, 1), "IP_SAN_LENGTH");
  rejects(changed(X509_RSA_DER_HEX, "0603551d13", 112, 4), "UNKNOWN_CRITICAL");
  rejects(changed(X509_RSA_DER_HEX, "06092a864886f70d01010b", 12, 10), "SIGNATURE_ALGORITHM_MISMATCH");
  rejects(changed(X509_RSA_DER_HEX, "0603551d13", 128, 2), "NONCANONICAL_OID");
  rejects(changed(X509_RSA_DER_HEX, "3236303932373233323031375a", 48, 12), "INVALID_UTC_Z");
  rejects(changed(X509_RSA_DER_HEX, "3236303932373233323031375a", 52), "REVERSED_VALIDITY");
  const huge = new Bytes(65537); huge.length = 65537; rejects(huge, "SIZE_CAP");
  console.log("X509_PARSER_NATIVE_PASS");
}
