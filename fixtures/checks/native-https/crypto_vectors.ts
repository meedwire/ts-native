import { console } from "native:console";
import { Bytes, bytesFromText } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { Aes128, sha256, hmacSha256, tlsPrf, gcmSeal, gcmOpen, fromHex, zeroBytes, constantTimeEqual, wipe, setByte } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";

function expectHex(actual: Bytes, expectedHex: string, label: string): void {
  const expected = fromHex(expectedHex);
  try { if (!constantTimeEqual(actual, expected)) { console.log(label); throw new Error(label); } }
  finally { wipe(actual); expected.close(); }
}
function rejectTag(aes: Aes128, nonce: Bytes, aad: Bytes, sealed: Bytes): void {
  let rejected = false;
  try { const unexpected = gcmOpen(aes, nonce, aad, sealed); unexpected.close(); }
  catch (error) { if (error instanceof Error && error.message === "TLS_BAD_RECORD_MAC") rejected = true; else throw error; }
  if (!rejected) throw new Error("GCM_AUTH_RELEASE");
}
function rejectPrimitive(aes: Aes128, nonce: Bytes, aad: Bytes, sealed: Bytes, code: string): void {
  let rejected = false;
  try { const unexpected = gcmOpen(aes, nonce, aad, sealed); unexpected.close(); }
  catch (error) { if (error instanceof Error && error.message === code) rejected = true; else throw error; }
  if (!rejected) throw new Error("GCM_INVALID_INPUT_ACCEPTED");
}
function runVectors(): void {
const abc = bytesFromText("abc");
expectHex(sha256(abc), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "SHA256_ABC"); abc.close();
const long = bytesFromText("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq");
expectHex(sha256(long), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1", "SHA256_MULTIBLOCK"); long.close();
const key = fromHex("0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b"); const message = bytesFromText("Hi There");
expectHex(hmacSha256(key, message), "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7", "RFC4231_HMAC"); key.close(); message.close();
const secret = fromHex("9bbe436ba940f017b17652849a71db35"); const seed = fromHex("a0ba9f936cda311827a6f796ffd5198c");
expectHex(tlsPrf(secret, "test label", seed, 100), "e3f229ba727be17b8d122620557cd453c2aab21d07c3d495329b52d4e61edb5a6b301791e90d35c9c9a46b4e14baf9af0fa022f7077def17abfd3797c0564bab4fbc91666e9def9b97fce34f796789baa48082d122ee42c5a72e5a5110fff70187347b66", "TLS_PRF"); secret.close(); seed.close();
const aesKey = fromHex("000102030405060708090a0b0c0d0e0f"); const aes = new Aes128(aesKey); const block = fromHex("00112233445566778899aabbccddeeff");
expectHex(aes.encrypt(block), "69c4e0d86a7b0430d8cdb78070b4c55a", "FIPS197_AES128"); block.close(); aes.close(); aesKey.close();
const zeros = zeroBytes(16); const gcm = new Aes128(zeros); const nonce = zeroBytes(12); const aad = zeroBytes(0);
const empty = zeroBytes(0);
expectHex(gcmSeal(gcm, nonce, aad, empty), "58e2fccefa7e3061367f1d57a4e7455a", "NIST_GCM_EMPTY"); empty.close();
const ciphertext = gcmSeal(gcm, nonce, aad, zeros);
const plain = gcmOpen(gcm, nonce, aad, ciphertext);
expectHex(plain, "00000000000000000000000000000000", "GCM_OPEN");
const expected = fromHex("0388dace60b6a392f328c2b971b2fe78ab6e47d42cec13bdf53a67b21257bddf");
if (!constantTimeEqual(ciphertext, expected)) throw new Error("NIST_GCM_BLOCK"); expected.close();
const invalidNonce = zeroBytes(8);
try { rejectPrimitive(gcm, invalidNonce, aad, ciphertext, "TLS_GCM_NONCE"); } finally { invalidNonce.close(); }
setByte(ciphertext, ciphertext.length - 1, ciphertext.at(ciphertext.length - 1) ^ 1);
rejectTag(gcm, nonce, aad, ciphertext);
ciphertext.length = 8; rejectTag(gcm, nonce, aad, ciphertext);
wipe(ciphertext); zeros.close(); gcm.close();
const validCiphertext = fromHex("0388dace60b6a392f328c2b971b2fe78ab6e47d42cec13bdf53a67b21257bddf");
try { rejectPrimitive(gcm, nonce, aad, validCiphertext, "TLS_AES_BLOCK"); } finally { validCiphertext.close(); }
nonce.close(); aad.close();
const k2 = fromHex("feffe9928665731c6d6a8f9467308308"); const a2 = new Aes128(k2);
const n2 = fromHex("cafebabefacedbaddecaf888"); const aad2 = fromHex("feedfacedeadbeeffeedfacedeadbeefabaddad2");
const p2 = fromHex("d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39");
expectHex(gcmSeal(a2, n2, aad2, p2), "42831ec2217774244b7221b784d0d49ce3aa212f2c02a4e035c17e2329aca12e21d514b25466931c7d8f6a5aac84aa051ba30b396a0aac973d58e0915bc94fbc3221a5db94fae95ae7121a47", "NIST_GCM_AAD_PARTIAL");
k2.close(); a2.close(); n2.close(); aad2.close(); p2.close();
console.log("TLS_CRYPTO_VECTORS_PASS");
}
try { runVectors(); }
catch (error) { console.log(error instanceof Error ? error.message : "TLS_CRYPTO_UNKNOWN_ERROR"); throw error; }
