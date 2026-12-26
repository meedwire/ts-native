import { console } from "native:console";
import { Bytes, bytesFromText } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { copyBytes, fromHex, setByte, wipe } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { verifyRsaPkcs1v15Sha256, verifyRsaPssSha256 } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/rsa";
import { parseX509Certificate } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/x509";
import { X509_RSA_DER_HEX } from "./x509_vectors";
import {
  RSA_3072_E3_PKCS1_HEX, RSA_3072_E3_PSS_HEX, RSA_3072_E3_SPKI_HEX,
  RSA_PKCS1_BAD_PADDING_HEX, RSA_PSS_BAD_TRAILER_HEX, RSA_PSS_SALT_0_HEX, RSA_PSS_SALT_32_HEX,
} from "./rsa_vectors";

function requireValue(ok: boolean, name: string): void { if (!ok) throw new Error("RSA_TEST_" + name); }
function invalidKey(spki: Bytes, message: Bytes, signature: Bytes, name: string): void {
  let rejected = false;
  try { rejected = !verifyRsaPkcs1v15Sha256(spki, message, signature); }
  catch (error) { rejected = true; }
  requireValue(rejected, name);
}

export function runRsaSignatures(): void {
  const certificateBytes = fromHex(X509_RSA_DER_HEX);
  const certificate = parseX509Certificate(certificateBytes);
  wipe(certificateBytes);
  const spki = certificate.spkiDer();
  const tbs = certificate.tbsDer();
  const pkcs1 = certificate.signatureBytes();
  const pss32 = fromHex(RSA_PSS_SALT_32_HEX);
  const pss0 = fromHex(RSA_PSS_SALT_0_HEX);
  const badPadding = fromHex(RSA_PKCS1_BAD_PADDING_HEX);
  const badTrailer = fromHex(RSA_PSS_BAD_TRAILER_HEX);
  try {
    requireValue(verifyRsaPkcs1v15Sha256(spki, tbs, pkcs1), "PKCS1_CERTIFICATE");
    requireValue(verifyRsaPssSha256(spki, tbs, pss32, 32), "PSS_SALT_32");
    requireValue(verifyRsaPssSha256(spki, tbs, pss0, 0), "PSS_SALT_0");
    requireValue(!verifyRsaPssSha256(spki, tbs, pss32, 0) && !verifyRsaPssSha256(spki, tbs, pss0, 32), "PSS_WRONG_SALT_LENGTH");
    requireValue(!verifyRsaPssSha256(spki, tbs, pss32, -1) && !verifyRsaPssSha256(spki, tbs, pss32, 224), "PSS_SALT_BOUND");
    requireValue(!verifyRsaPssSha256(spki, tbs, pkcs1, 32) && !verifyRsaPkcs1v15Sha256(spki, tbs, pss32), "CROSS_SCHEME");
    requireValue(!verifyRsaPkcs1v15Sha256(spki, tbs, badPadding), "PKCS1_BAD_PADDING");
    requireValue(!verifyRsaPssSha256(spki, tbs, badTrailer, 32), "PSS_BAD_TRAILER");

    const alteredMessage = copyBytes(tbs);
    try {
      setByte(alteredMessage, 20, alteredMessage.at(20) ^ 1);
      requireValue(!verifyRsaPkcs1v15Sha256(spki, alteredMessage, pkcs1), "PKCS1_MESSAGE_TAMPER");
      requireValue(!verifyRsaPssSha256(spki, alteredMessage, pss32, 32), "PSS_MESSAGE_TAMPER");
    } finally { wipe(alteredMessage); }
    const alteredSignature = copyBytes(pkcs1);
    try {
      setByte(alteredSignature, 100, alteredSignature.at(100) ^ 1);
      requireValue(!verifyRsaPkcs1v15Sha256(spki, tbs, alteredSignature), "PKCS1_SIGNATURE_TAMPER");
    } finally { wipe(alteredSignature); }
    const alteredPss = copyBytes(pss32);
    try {
      setByte(alteredPss, 100, alteredPss.at(100) ^ 1);
      requireValue(!verifyRsaPssSha256(spki, tbs, alteredPss, 32), "PSS_SIGNATURE_TAMPER");
    } finally { wipe(alteredPss); }
    const shortSignature = copyBytes(pkcs1, 1);
    try { requireValue(!verifyRsaPkcs1v15Sha256(spki, tbs, shortSignature), "SIGNATURE_LENGTH"); }
    finally { wipe(shortSignature); }
    const outOfRange = new Bytes(256);
    try {
      for (let i = 0; i < 256; i++) outOfRange.push(255);
      requireValue(!verifyRsaPkcs1v15Sha256(spki, tbs, outOfRange), "SIGNATURE_RANGE");
    } finally { wipe(outOfRange); }
    const badSpki = copyBytes(spki);
    try {
      setByte(badSpki, badSpki.length - 1, 0);
      invalidKey(badSpki, tbs, pkcs1, "INVALID_EXPONENT");
    } finally { wipe(badSpki); }
    requireValue(pkcs1.length === 256 && pss32.length === 256 && pss0.length === 256, "SOURCE_OWNERSHIP");
  } finally { wipe(spki); wipe(tbs); wipe(pkcs1); wipe(pss32); wipe(pss0); wipe(badPadding); wipe(badTrailer); certificate.close(); }

  const wideSpki = fromHex(RSA_3072_E3_SPKI_HEX);
  const wideMessage = bytesFromText("RSA wide modulus and exponent-three vector");
  const widePkcs1 = fromHex(RSA_3072_E3_PKCS1_HEX);
  const widePss = fromHex(RSA_3072_E3_PSS_HEX);
  try {
    requireValue(verifyRsaPkcs1v15Sha256(wideSpki, wideMessage, widePkcs1), "WIDE_PKCS1_E3");
    requireValue(verifyRsaPssSha256(wideSpki, wideMessage, widePss, 32), "WIDE_PSS_E3");
  } finally { wipe(wideSpki); wipe(wideMessage); wipe(widePkcs1); wipe(widePss); }
  console.log("RSA_SIGNATURES_NATIVE_PASS");
}
