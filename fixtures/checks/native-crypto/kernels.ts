/**
 * native:crypto known answers: FIPS-197 (key schedule A.1, cipher C.1), the
 * complete AES-128-GCM of McGrew–Viega test case 4 built from the kernels
 * (CTR from J0+1, GHASH over A, C and the length block, tag = E(J0) ^ S), and
 * SHA-256("abc") padded by hand into one block. A kernel whose `has*` is false
 * is skipped, never called; which ones each architecture reports is asserted by
 * scripts/crypto/check-native-crypto-kernels.ts.
 */
import { console } from "native:console";
import { crypto } from "native:crypto";
import { mem } from "native:mem";
import { buffer, fromHexBuffer, releaseBuffer, toHex } from "./kernel_io";

function expectHex(label: string, actual: string, expected: string): void {
  if (actual !== expected) throw new Error("NATIVE_CRYPTO_KAT " + label + " " + actual);
}

if (crypto.hasAes()) {
  const schedule = buffer(176);
  const fipsKey = fromHexBuffer("2b7e151628aed2a6abf7158809cf4f3c");
  crypto.aes128ExpandKey(fipsKey, schedule);
  expectHex("expand", toHex(mem.addr(schedule) + 160, 16), "d014f9a8c9ee2589e13f0cc8b6630ca6");
  releaseBuffer(fipsKey);

  const cipherKey = fromHexBuffer("000102030405060708090a0b0c0d0e0f");
  crypto.aes128ExpandKey(cipherKey, schedule);
  const block = fromHexBuffer("00112233445566778899aabbccddeeff");
  crypto.aes128EncryptBlock(schedule, block, block);
  expectHex("cipher", toHex(block, 16), "69c4e0d86a7b0430d8cdb78070b4c55a");
  releaseBuffer(block);
  releaseBuffer(cipherKey);

  const gcmKey = fromHexBuffer("feffe9928665731c6d6a8f9467308308");
  crypto.aes128ExpandKey(gcmKey, schedule);
  const plain = fromHexBuffer("d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72" +
    "1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39");
  const aad = fromHexBuffer("feedfacedeadbeeffeedfacedeadbeefabaddad2");
  const counter = fromHexBuffer("cafebabefacedbaddecaf88800000002");
  const sealed = buffer(60);
  mem.copy(sealed, plain, 60);
  crypto.aes128Ctr(schedule, counter, sealed, 60);
  expectHex("gcm-ctr", toHex(sealed, 60), "42831ec2217774244b7221b784d0d49ce3aa212f2c02a4e035c17e2329aca12e" +
    "21d514b25466931c7d8f6a5aac84aa051ba30b396a0aac973d58e091");
  expectHex("gcm-counter", toHex(counter, 16), "cafebabefacedbaddecaf88800000006");
  const zero = buffer(16);
  const h = buffer(16);
  crypto.aes128EncryptBlock(schedule, zero, h);
  expectHex("gcm-h", toHex(h, 16), "b83b533708bf535d0aa6e52980d53b78");
  const lengths = fromHexBuffer("00000000000000a000000000000001e0");
  const tag = buffer(16);
  crypto.ghash(h, tag, aad, 20);
  crypto.ghash(h, tag, sealed, 60);
  crypto.ghash(h, tag, lengths, 16);
  const j0 = fromHexBuffer("cafebabefacedbaddecaf88800000001");
  crypto.aes128EncryptBlock(schedule, j0, j0);
  for (let i = 0; i < 16; i++) mem.writeU8(tag, i, mem.readU8(tag, i) ^ mem.readU8(j0, i));
  expectHex("gcm-tag", toHex(tag, 16), "5bc94fbc3221a5db94fae95ae7121a47");
  for (const address of [j0, tag, lengths, h, zero, sealed, counter, aad, plain, gcmKey, schedule]) releaseBuffer(address);
}
if (crypto.hasSha256()) {
  const state = fromHexBuffer("6a09e667bb67ae853c6ef372a54ff53a510e527f9b05688c1f83d9ab5be0cd19");
  const block = buffer(64);
  mem.writeU8(block, 0, 97);
  mem.writeU8(block, 1, 98);
  mem.writeU8(block, 2, 99);
  mem.writeU8(block, 3, 128);
  mem.writeU8(block, 63, 24);
  crypto.sha256Blocks(state, block, 1);
  expectHex("sha256", toHex(state, 32), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  releaseBuffer(block);
  releaseBuffer(state);
}
console.log("NATIVE_CRYPTO_KERNELS_PASS");
