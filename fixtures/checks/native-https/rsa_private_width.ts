import "native:string";
import { console } from "native:console";
import { stringFromCharCode } from "native:string";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { fromHex, wipe } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { RsaPrivateKeyCt } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/rsa-sign-ct";

function toHex(bytes: Bytes): string {
  const digits = "0123456789abcdef";
  let output = "";
  for (let i = 0; i < bytes.length; i++) {
    const value = bytes.at(i);
    output += stringFromCharCode(digits.byteAt(value >>> 4));
    output += stringFromCharCode(digits.byteAt(value & 15));
  }
  return output;
}

export function runRsaPrivateWidth(pkcs8Hex: string, messageHex: string, saltHex: string): void {
  const der = fromHex(pkcs8Hex);
  const message = fromHex(messageHex);
  const salt = fromHex(saltHex);
  let key: RsaPrivateKeyCt | null = null;
  try {
    key = new RsaPrivateKeyCt(der);
    if (key.modulusBits !== 2049) throw new Error("RSA_WIDTH_MODULUS");
    const signature = key.signPssSha256(message, salt);
    try { console.log("RSA_WIDTH_SIGNATURE=" + toHex(signature)); }
    finally { wipe(signature); }
  } finally {
    key?.close();
    wipe(der); wipe(message); wipe(salt);
  }
  console.log("RSA_PRIVATE_WIDTH_NATIVE_PASS");
}
