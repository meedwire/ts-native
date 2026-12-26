// crypto.createCipheriv/createDecipheriv (aes-128-gcm) and publicEncrypt
// against Node: ciphertext and tag for a fixed key/iv/AAD, chunked updates,
// decryption with the tag and its failure on a wrong tag, errors, and RSA
// public encryption (no padding is deterministic; PKCS#1 v1.5 and OAEP are
// checked by length and by differing on each call).
import { console } from "native:console";
import { Buffer } from "native:buffer";
import crypto, { createCipheriv, createDecipheriv, publicEncrypt } from "native:crypto";
import { agent1Cert } from "../native-tls/tls_keys.ts";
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

const key = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");
const iv = Buffer.from("cafebabefacedbaddecaf888", "hex");
const aad = Buffer.from("feedfacedeadbeef", "hex");
const plain = "The quick brown fox jumps over the lazy dog, twice: the quick brown fox.";

const cipher = createCipheriv("aes-128-gcm", key, iv);
cipher.setAAD(aad);
const part1 = cipher.update(plain.slice(0, 20));
const part2 = cipher.update(Buffer.from(plain.slice(20)));
const last = cipher.final();
const tag = cipher.getAuthTag();
const sealed = Buffer.concat([part1, part2, last]);
console.log(part1.length, part2.length, last.length, sealed.toString("hex"));
console.log(tag.toString("hex"));

const decipher = createDecipheriv("aes-128-gcm", key, iv);
decipher.setAAD(aad);
decipher.setAuthTag(tag);
const opened = Buffer.concat([decipher.update(sealed), decipher.final()]).toString("utf8");
console.log(opened === plain);

const bad = createDecipheriv("aes-128-gcm", key, iv);
bad.setAAD(aad);
bad.setAuthTag(Buffer.alloc(16));
bad.update(sealed);
console.log(errorLine(() => { bad.final(); }));
console.log(errorLine(() => { createCipheriv("aes-999-xyz", key, iv); }));
console.log(errorLine(() => { createCipheriv("aes-128-gcm", Buffer.alloc(5), iv); }));
console.log(crypto.getCiphers().includes("aes-128-gcm"));

const raw = Buffer.alloc(256, 1);
console.log(publicEncrypt({ key: agent1Cert, padding: crypto.constants.RSA_NO_PADDING }, raw).toString("hex").slice(0, 64));
const v15a = publicEncrypt({ key: agent1Cert, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from("secret"));
const v15b = publicEncrypt({ key: agent1Cert, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from("secret"));
const oaep = publicEncrypt(agent1Cert, Buffer.from("secret"));
console.log(v15a.length, oaep.length, v15a.equals(v15b));
console.log(errorLine(() => { publicEncrypt({ key: agent1Cert, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.alloc(250)); }));
