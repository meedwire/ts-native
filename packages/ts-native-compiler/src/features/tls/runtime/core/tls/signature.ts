/** The signatures this TLS checks: which hash and padding each algorithm means, for a certificate and for a handshake. */
import { Bytes } from "../bytes";
import { wipe } from "./crypto";
import { hashOf, type HashName } from "./hash";
import { P256, P384, P521, verifyEcdsaDigest, type Curve } from "./prime-curve";
import { verifyRsaPkcs1v15Digest, verifyRsaPssHash } from "./rsa";

export type SignatureAlgorithm = { kind: "ecdsa" | "pkcs1" | "pss"; hash: HashName };

/** The curve of a certificate's key type, null for RSA. */
function curveOf(keyType: string): Curve | null {
  if (keyType === "ec-p256") return P256;
  if (keyType === "ec-p384") return P384;
  if (keyType === "ec-p521") return P521;
  return null;
}

/** Whether `spki`, of `keyType`, made `signature` over `message`; false too for an algorithm of another kind of key. */
export function signatureHolds(keyType: string, spki: Bytes, algorithm: SignatureAlgorithm, message: Bytes, signature: Bytes): boolean {
  const curve = curveOf(keyType);
  if ((curve === null) !== (algorithm.kind !== "ecdsa") || (curve === null && keyType !== "rsa")) return false;
  if (algorithm.kind === "pss") return verifyRsaPssHash(spki, algorithm.hash, message, signature);
  const digest = hashOf(algorithm.hash, message);
  try {
    return curve !== null ? verifyEcdsaDigest(curve, spki, digest, signature) : verifyRsaPkcs1v15Digest(spki, algorithm.hash, digest, signature);
  } finally { wipe(digest); }
}

/** SignatureScheme codes in the order offered. The PKCS#1 ones only ever sign a certificate, or a TLS 1.2 handshake. */
export const OFFERED_SIGNATURES = [0x0403, 0x0503, 0x0603, 0x0804, 0x0805, 0x0806, 0x0401, 0x0501, 0x0601];

export function signatureAlgorithm(scheme: number): SignatureAlgorithm | null {
  if (OFFERED_SIGNATURES.indexOf(scheme) < 0) return null;
  const strength = scheme >= 0x0800 ? scheme & 15 : (scheme >>> 8);
  const hash: HashName = strength === 4 ? "sha256" : strength === 5 ? "sha384" : "sha512";
  return { kind: scheme >= 0x0800 ? "pss" : (scheme & 255) === 3 ? "ecdsa" : "pkcs1", hash };
}

/** The algorithm of a TLS 1.3 CertificateVerify, null when that key may not use it: ECDSA names the curve and PKCS#1 is out (RFC 8446 section 4.2.3). */
export function handshakeAlgorithm(scheme: number, keyType: string): SignatureAlgorithm | null {
  const algorithm = signatureAlgorithm(scheme);
  if (algorithm === null) return null;
  if (algorithm.kind === "pss") return keyType === "rsa" ? algorithm : null;
  if (algorithm.kind === "pkcs1") return null;
  const curve = algorithm.hash === "sha256" ? "ec-p256" : algorithm.hash === "sha384" ? "ec-p384" : "ec-p521";
  return keyType === curve ? algorithm : null;
}
