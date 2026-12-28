// crypto.createSign/createVerify with RSA-SHA256 (JWT's RS256) against Node:
// PKCS#1 v1.5 is deterministic, so the signature is compared byte by byte;
// a changed message, a changed signature, another key and a short signature
// do not verify; and the errors are Node's.
import { console } from "native:console";
import { Buffer } from "native:buffer";
import crypto, { createSign, createVerify } from "native:crypto";
import { signCert, signKey, signKeyPkcs1, signPublicKey, otherPublicKey } from "./sign_keys.ts";
import "native:string";

function errorLine(run: () => void): string {
  try {
    run();
    return "no error";
  } catch (error) {
    if (!(error instanceof Error)) return "thrown non-error";
    const e = error as Error & { code?: string };
    return e.name + " " + e.code + ": " + e.message;
  }
}

const message = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c3XDoXJpbyJ9";
const signature = createSign("RSA-SHA256").update(message).sign(signKey);
console.log(signature.length, signature.toString("hex"));
console.log(createSign("sha256").update(message.slice(0, 7)).update(Buffer.from(message.slice(7))).sign(signKeyPkcs1, "base64url"));
console.log(createSign("RSA-SHA256").update("6f6c61", "hex").sign({ key: signKey, padding: crypto.constants.RSA_PKCS1_PADDING }, "base64"));
console.log(createSign("RSA-SHA256").sign(Buffer.from(signKey), "hex").slice(0, 32));

function check(text: string, key: string, bytes: Uint8Array): boolean {
  return createVerify("RSA-SHA256").update(text).verify(key, bytes);
}
console.log(check(message, signCert, signature), check(message, signPublicKey, signature));
console.log(createVerify("sha256").update(message).verify(signCert, signature.toString("base64url"), "base64url"));
console.log(check(message + "x", signCert, signature), check(message, otherPublicKey, signature));
let refused = 0;
for (let at = 0; at < signature.length; at += 37) {
  const changed = Buffer.from(signature);
  changed[at] = (signature[at] ?? 0) ^ 1;
  if (!check(message, signCert, changed)) refused += 1;
}
console.log(refused);
console.log(check(message, signCert, signature.subarray(1)), check(message, signCert, Buffer.alloc(256, 255)), check(message, signCert, Buffer.alloc(0)));

console.log(errorLine(() => { createSign("foo"); }));
console.log(errorLine(() => { createVerify("foo"); }));
console.log(errorLine(() => { createSign("sha256").update("a").sign("not a key"); }));
console.log(errorLine(() => { createSign("sha256").update("a").sign(signPublicKey); }));
console.log(errorLine(() => { createVerify("sha256").update("a").verify("not a key", "aa", "hex"); }));
console.log(errorLine(() => {
  const sign = createSign("sha256").update("a");
  sign.sign(signKey);
  sign.sign(signKey);
}));
console.log(errorLine(() => {
  const verify = createVerify("sha256").update("a");
  verify.verify(signCert, "aa", "hex");
  verify.update("b");
}));
