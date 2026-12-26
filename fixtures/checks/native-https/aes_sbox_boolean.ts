import { console } from "native:console";
import { stringFromCharCode } from "native:string";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { Aes128, fromHex, gcmSeal, setByte, wipe, zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";

const REFERENCE_SBOX = fromHex("637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0add4a2af9ca472c0b7fd9326363ff7cc34a5e5f171d8311504c723c31896059a071280e2eb27b27509832c1a1b6e5aa0523bd6b329e32f8453d100ed20fcb15b6acbbe394a4c58cfd0efaafb434d338545f9027f503c9fa851a3408f929d38f5bcb6da2110fff3d2cd0c13ec5f974417c4a77e3d645d197360814fdc222a908846eeb814de5e0bdbe0323a0a4906245cc2d3ac629195e479e7c8376d8dd54ea96c56f4ea657aae08ba78252e1ca6b4c6e8dd741f4bbd8b8a703eb5664803f60e613557b986c11d9ee1f8981169d98e949b1e87e9ce5528df8ca1890dbfe6426841992d0fb054bb16");
const DIGITS = "0123456789abcdef";

function hex(bytes: Bytes): string {
  let result = "";
  for (let i = 0; i < bytes.length; i++) {
    const octet = bytes.at(i);
    result += stringFromCharCode(DIGITS.byteAt(Math.floor(octet / 16)));
    result += stringFromCharCode(DIGITS.byteAt(octet % 16));
  }
  return result;
}

function pattern(length: number, sample: number, multiplier: number, offset: number): Bytes {
  const bytes = zeroBytes(length);
  for (let i = 0; i < length; i++) setByte(bytes, i, (sample * 73 + i * multiplier + offset) & 255);
  return bytes;
}

try {
  // In the first AES-128 key-schedule word, byte 0 is S(key[13]) xor rcon.
  for (let value = 0; value < 256; value++) {
    const key = zeroBytes(16);
    try {
      setByte(key, 13, value);
      const aes = new Aes128(key);
      try {
        if (aes.schedule.at(16) !== (REFERENCE_SBOX.at(value) ^ 1)) throw new Error("AES_SBOX_EXHAUSTIVE");
      } finally { aes.close(); }
    } finally { wipe(key); }
  }

  for (let sample = 0; sample < 32; sample++) {
    const key = pattern(16, sample, 19, 7);
    const block = pattern(16, sample, 31, 11);
    const nonce = pattern(12, sample, 17, 5);
    const aad = pattern(sample % 9, sample, 13, 3);
    const plaintext = pattern(sample % 65, sample, 29, 23);
    try {
      const aes = new Aes128(key);
      try {
        const encrypted = aes.encrypt(block);
        try { console.log("AES_DIFF " + sample + " " + hex(encrypted)); }
        finally { wipe(encrypted); }
        const sealed = gcmSeal(aes, nonce, aad, plaintext);
        try { console.log("GCM_DIFF " + sample + " " + hex(sealed)); }
        finally { wipe(sealed); }
      } finally { aes.close(); }
    } finally { wipe(key); wipe(block); wipe(nonce); wipe(aad); wipe(plaintext); }
  }
  console.log("AES_SBOX_BOOLEAN_PASS");
} finally { REFERENCE_SBOX.close(); }
