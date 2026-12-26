import { console } from "native:console";
import { Bytes, bytesFromText } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { fromHex, setByte } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { verifyEcdsaP256Sha256 } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/p256";

function rejectKey(key: Bytes, message: Bytes, signature: Bytes): void {
  let rejected = false;
  try { verifyEcdsaP256Sha256(key, message, signature); }
  catch (error) { if (error instanceof Error) rejected = true; else throw error; }
  if (!rejected) throw new Error("P256_BAD_KEY_ACCEPTED");
}

/** Independent keys and messages supplied by the Node differential oracle. */
export function runEcdsaP256CorpusVector(spkiHex: string, messageHex: string, signatureHex: string): void {
  const key = fromHex(spkiHex);
  const message = fromHex(messageHex);
  const signature = fromHex(signatureHex);
  try {
    if (!verifyEcdsaP256Sha256(key, message, signature)) throw new Error("P256_CORPUS_VALID_REJECTED");
  } finally { key.close(); message.close(); signature.close(); }
}

/** The signature must be well-formed and in range, yet fail verification. */
export function rejectEcdsaP256CorpusVector(spkiHex: string, messageHex: string, signatureHex: string): void {
  const key = fromHex(spkiHex);
  const message = fromHex(messageHex);
  const signature = fromHex(signatureHex);
  try {
    if (verifyEcdsaP256Sha256(key, message, signature)) throw new Error("P256_CORPUS_INVALID_ACCEPTED");
  } finally { key.close(); message.close(); signature.close(); }
}

export function runEcdsaP256Vectors(spkiHex: string, signatureHex: string): void {
  const key = fromHex(spkiHex);
  const signature = fromHex(signatureHex);
  const message = bytesFromText("ts-native P-256 verifier differential vector");
  const wrongMessage = bytesFromText("ts-native P-256 verifier differential vector!");
  const wrongSignature = fromHex(signatureHex);
  const malformedSignature = fromHex(signatureHex);
  const zeroR = fromHex(signatureHex);
  const zeroS = fromHex(signatureHex);
  const badLength = fromHex(signatureHex);
  const offCurveKey = fromHex(spkiHex);
  const noncanonicalKey = fromHex(spkiHex);
  const compressedKey = fromHex(spkiHex);
  const wrongAlgorithm = fromHex(spkiHex);
  const truncatedKey = new Bytes(key.length);
  try {
    if (!verifyEcdsaP256Sha256(key, message, signature)) throw new Error("P256_VALID_REJECTED");
    if (verifyEcdsaP256Sha256(key, wrongMessage, signature)) throw new Error("P256_MESSAGE_MUTATION_ACCEPTED");
    setByte(wrongSignature, wrongSignature.length - 1, wrongSignature.at(wrongSignature.length - 1) ^ 1);
    if (verifyEcdsaP256Sha256(key, message, wrongSignature)) throw new Error("P256_SIGNATURE_MUTATION_ACCEPTED");
    setByte(malformedSignature, 2, 3);
    if (verifyEcdsaP256Sha256(key, message, malformedSignature)) throw new Error("P256_MALFORMED_DER_ACCEPTED");
    const rLength = zeroR.at(3);
    for (let i = 0; i < rLength; i++) setByte(zeroR, 4 + i, 0);
    if (verifyEcdsaP256Sha256(key, message, zeroR)) throw new Error("P256_ZERO_R_ACCEPTED");
    const sStart = 6 + rLength;
    const sLength = zeroS.at(5 + rLength);
    for (let i = 0; i < sLength; i++) setByte(zeroS, sStart + i, 0);
    if (verifyEcdsaP256Sha256(key, message, zeroS)) throw new Error("P256_ZERO_S_ACCEPTED");
    setByte(badLength, 1, badLength.at(1) - 1);
    if (verifyEcdsaP256Sha256(key, message, badLength)) throw new Error("P256_BAD_LENGTH_ACCEPTED");
    const orderHex = "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551";
    const badR = fromHex("3026022100" + orderHex + "020101");
    const badS = fromHex("3026020101022100" + orderHex);
    const negativeR = fromHex("3006020180020101");
    const paddedR = fromHex("300702020001020101");
    try {
      if (verifyEcdsaP256Sha256(key, message, badR)) throw new Error("P256_ORDER_R_ACCEPTED");
      if (verifyEcdsaP256Sha256(key, message, badS)) throw new Error("P256_ORDER_S_ACCEPTED");
      if (verifyEcdsaP256Sha256(key, message, negativeR)) throw new Error("P256_NEGATIVE_R_ACCEPTED");
      if (verifyEcdsaP256Sha256(key, message, paddedR)) throw new Error("P256_PADDED_R_ACCEPTED");
    } finally { badR.close(); badS.close(); negativeR.close(); paddedR.close(); }
    setByte(offCurveKey, offCurveKey.length - 1, offCurveKey.at(offCurveKey.length - 1) ^ 1);
    rejectKey(offCurveKey, message, signature);
    for (let i = 0; i < 32; i++) setByte(noncanonicalKey, noncanonicalKey.length - 65 + 1 + i, 255);
    rejectKey(noncanonicalKey, message, signature);
    setByte(compressedKey, compressedKey.length - 65, 2);
    rejectKey(compressedKey, message, signature);
    setByte(wrongAlgorithm, 6, wrongAlgorithm.at(6) ^ 1);
    rejectKey(wrongAlgorithm, message, signature);
    truncatedKey.append(key, 0, key.length - 1);
    rejectKey(truncatedKey, message, signature);
    if (key.data === 0 || signature.data === 0 || message.data === 0) throw new Error("P256_BORROWED_INPUT");
    console.log("P256_VERIFY_NATIVE_PASS");
  } finally {
    key.close(); signature.close(); message.close(); wrongMessage.close();
    wrongSignature.close(); malformedSignature.close(); zeroR.close(); zeroS.close(); badLength.close();
    offCurveKey.close(); noncanonicalKey.close(); compressedKey.close(); wrongAlgorithm.close();
    truncatedKey.close();
  }
}
