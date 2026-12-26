/** SHA-256, HMAC and AES-128-GCM through tls/crypto on whichever engine the process selected. */
import "native:string";
import { console } from "native:console";
import { stringFromCharCode } from "native:string";
import { mem } from "native:mem";
import { Bytes, MAX_BYTES } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { Aes128, cryptoEngine, fromHex, gcmOpen, gcmSeal, hmacSha256, setByte, sha256, wipe } from
  "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";

const ENGINE_DIGITS = "0123456789abcdef";
function engineHex(bytes: Bytes): string {
  let result = "";
  for (let i = 0; i < bytes.length; i++) {
    const octet = bytes.at(i);
    result += stringFromCharCode(ENGINE_DIGITS.byteAt(octet >>> 4));
    result += stringFromCharCode(ENGINE_DIGITS.byteAt(octet & 15));
  }
  return result;
}

export function reportEngine(): void { console.log("ENGINE " + cryptoEngine()); }

export function runHash(keyHex: string, messageHex: string): void {
  const key = fromHex(keyHex);
  const message = fromHex(messageHex);
  const digest = sha256(message);
  const mac = hmacSha256(key, message);
  console.log("HASH " + engineHex(digest) + " " + engineHex(mac));
  wipe(mac); wipe(digest); message.close(); key.close();
}

export function runGcm(keyHex: string, nonceHex: string, aadHex: string, plainHex: string): void {
  const key = fromHex(keyHex);
  const aes = new Aes128(key);
  const nonce = fromHex(nonceHex);
  const aad = fromHex(aadHex);
  const plain = fromHex(plainHex);
  const sealed = gcmSeal(aes, nonce, aad, plain);
  const opened = gcmOpen(aes, nonce, aad, sealed);
  let rejected = false;
  setByte(sealed, sealed.length - 1, sealed.at(sealed.length - 1) ^ 1);
  try { wipe(gcmOpen(aes, nonce, aad, sealed)); }
  catch (error) { rejected = true; }
  setByte(sealed, sealed.length - 1, sealed.at(sealed.length - 1) ^ 1);
  console.log("GCM " + engineHex(sealed) + " opened=" + (engineHex(opened) === plainHex) + " tamper=" + rejected);
  wipe(opened); wipe(sealed); plain.close(); aad.close(); nonce.close(); aes.close(); key.close();
}

/** Misuse fails with the same codes on both engines: closed key, closed input. */
export function runMisuse(): void {
  const key = fromHex("000102030405060708090a0b0c0d0e0f");
  const aes = new Aes128(key);
  aes.close();
  const nonce = fromHex("000000000000000000000000");
  const data = fromHex("00112233");
  let seal = "none";
  try { wipe(gcmSeal(aes, nonce, data, data)); } catch (error) { if (error instanceof Error) seal = error.message; }
  let open = "none";
  const sealed = fromHex("00112233445566778899aabbccddeeff00112233");
  try { wipe(gcmOpen(aes, nonce, data, sealed)); } catch (error) { if (error instanceof Error) open = error.message; }
  let block = "none";
  try { wipe(aes.encrypt(data)); } catch (error) { if (error instanceof Error) block = error.message; }
  const closed = fromHex("61");
  closed.close();
  let hash = "none";
  try { wipe(sha256(closed)); } catch (error) { if (error instanceof Error) hash = error.message; }
  // The padded copy of the TS path cannot exceed MAX_BYTES; neither may the kernel's input.
  const largest = new Bytes(MAX_BYTES - 9);
  largest.length = MAX_BYTES - 9;
  mem.fill(largest.data, 165, MAX_BYTES - 9);
  const digest = sha256(largest);
  const tooLong = new Bytes(MAX_BYTES - 8);
  tooLong.length = MAX_BYTES - 8;
  let limit = "none";
  try { wipe(sha256(tooLong)); } catch (error) { if (error instanceof Error) limit = error.message; }
  console.log("MISUSE seal=" + seal + " open=" + open + " block=" + block + " hash=" + hash +
    " limit=" + limit + " largest=" + engineHex(digest));
  wipe(digest); tooLong.close(); largest.close();
  sealed.close(); data.close(); nonce.close(); key.close();
}
