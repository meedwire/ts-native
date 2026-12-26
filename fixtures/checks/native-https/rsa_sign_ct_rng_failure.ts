import "native:string";
import { console } from "native:console";
import { stringFromCharCode } from "native:string";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { randomBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/random";
import { copyBytes, fromHex, wipe } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { verifyRsaPssSha256 } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/rsa";
import { RsaPrivateKeyCt } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/rsa-sign-ct";

function requireValue(ok: boolean, label: string): void {
  if (!ok) throw new Error("RSA_SIGN_CT_FAILURE_" + label);
}
function expectError(action: () => void, expected: string): void {
  let matched = false;
  try { action(); }
  catch (error) {
    if (error instanceof Error && error.message === expected) matched = true;
    else throw error;
  }
  if (!matched) throw new Error("RSA_SIGN_CT_FAILURE_EXPECTED_" + expected);
}
function closed(bytes: Bytes | null): boolean {
  return bytes !== null && bytes.data === 0 && bytes.length === 0 && bytes.capacity === 0;
}
function hex(bytes: Bytes): string {
  const digits = "0123456789abcdef";
  let result = "";
  for (let i = 0; i < bytes.length; i++) {
    const octet = bytes.at(i);
    result += stringFromCharCode(digits.byteAt(Math.floor(octet / 16)));
    result += stringFromCharCode(digits.byteAt(octet % 16));
  }
  return result;
}

/** First blinding draw uses the kernel; the second draw fails once at the same dependency seam. */
export function runRsaSignCtRngFailure(pkcs8Hex: string, spkiHex: string,
  messageHex: string, saltHex: string): void {
  const source = fromHex(pkcs8Hex);
  const spki = fromHex(spkiHex);
  const message = fromHex(messageHex);
  const salt = fromHex(saltHex);
  let firstEntropy: Bytes | null = null;
  let shortEntropy: Bytes | null = null;
  let draws = 0;
  let failSecondDraw = true;
  function entropySource(length: number): Bytes {
    draws++;
    if (failSecondDraw && draws === 2) {
      failSecondDraw = false;
      throw new Error("TLS_RANDOM_UNAVAILABLE");
    }
    if (draws === 3) {
      shortEntropy = randomBytes(1);
      return shortEntropy;
    }
    const entropy = randomBytes(length);
    if (draws === 1) firstEntropy = entropy;
    return entropy;
  }
  try {
    const key = new RsaPrivateKeyCt(source, entropySource);
    wipe(source);
    requireValue(closed(source), "SOURCE_CLOSED");
    try {
      expectError(() => { const signature = key.signPssSha256(message, salt); wipe(signature); },
        "TLS_RANDOM_UNAVAILABLE");
      requireValue(draws === 2 && closed(firstEntropy), "FIRST_KERNEL_ENTROPY_CLOSED");
      expectError(() => { const signature = key.signPssSha256(message, salt); wipe(signature); },
        "TLS_RANDOM_UNAVAILABLE");
      requireValue(draws === 3 && closed(shortEntropy), "SHORT_ENTROPY_WIPED");
      const shortSalt = copyBytes(salt, 0, 31);
      try {
        expectError(() => { const signature = key.signPssSha256(message, shortSalt); wipe(signature); },
          "RSA_SIGN_SALT_LENGTH");
        requireValue(draws === 3, "INVALID_SALT_DID_NOT_REQUEST_ENTROPY");
      } finally { wipe(shortSalt); }
      const signature = key.signPssSha256(message, salt);
      try {
        requireValue(draws === 5 && verifyRsaPssSha256(spki, message, signature, 32), "REUSE_AFTER_FAILURE");
        console.log("RSA_SIGN_CT_FAILURE_HEX=" + hex(signature));
      } finally { wipe(signature); }
    } finally { key.close(); }
    expectError(() => { const signature = key.signPssSha256(message, salt); wipe(signature); },
      "RSA_SIGN_CLOSED");
    console.log("RSA_SIGN_CT_RNG_FAILURE_NATIVE_PASS");
  } finally {
    wipe(source); wipe(spki); wipe(message); wipe(salt);
  }
}
