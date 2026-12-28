/**
 * TLS primitives. AES-128, GHASH and SHA-256 run on the CPU's instructions
 * through native:crypto when present, else on the raw-word software engine of
 * crypto-raw.ts. No host cryptography dependency either way.
 */
import "native:string";
import { crypto as cpu } from "native:crypto";
import { foreign, type i32, type ptr, type utf8 } from "native:ffi";
import { mem } from "native:mem";
import { Bytes, MAX_BYTES, type BytesReleasePolicy } from "../bytes";
import { aes128CtrRaw, aes128EncryptRaw, aes128ExpandKeyRaw, ghashRaw, sha256BlocksRaw } from "./crypto-raw";

const readEnvironment = foreign.lib("c").fn<(name: utf8) => ptr>("getenv");
/**
 * Like OPENSSL_armcap: with NTSC_CRYPTO_SOFTWARE set (any value) the TS kernels
 * run even on capable CPUs, so one binary exercises both paths.
 */
const SOFTWARE_CRYPTO_ONLY = readEnvironment("NTSC_CRYPTO_SOFTWARE") !== 0;
const HARDWARE_AES = !SOFTWARE_CRYPTO_ONLY && cpu.hasAes();
const HARDWARE_SHA256 = !SOFTWARE_CRYPTO_ONLY && cpu.hasSha256();
/** Which kernels this process uses, for diagnostics and gates. */
export function cryptoEngine(): string {
  return "aes=" + (HARDWARE_AES ? "hardware" : "software") + " sha256=" + (HARDWARE_SHA256 ? "hardware" : "software");
}

export function zeroBytes(length: number, releasePolicy: BytesReleasePolicy = "ordinary"): Bytes {
  const out = new Bytes(length === 0 ? 1 : length, releasePolicy);
  mem.fill(out.data, 0, length);
  out.length = length;
  return out;
}
export function setByte(bytes: Bytes, offset: number, value: number): void {
  if (offset < 0 || offset >= bytes.length) throw new Error("TLS_BYTES_RANGE");
  mem.writeU8(bytes.data, offset, value & 255);
}
/** Zeroes this live allocation now, then closes it; keep for buffers without erase policy. */
export function wipe(bytes: Bytes): void {
  if (bytes.data !== 0) mem.fill(bytes.data, 0, bytes.capacity);
  bytes.close();
}
export function copyBytes(bytes: Bytes, start: number = 0, length: number = -1,
  releasePolicy: BytesReleasePolicy = "ordinary"): Bytes {
  const count = length === -1 ? bytes.length - start : length;
  if (bytes.data === 0 || start < 0 || count < 0 || start % 1 !== 0 || count % 1 !== 0 ||
    start + count > bytes.length) throw new Error("HTTP_BYTES_RANGE");
  const out = new Bytes(count > 0 ? count : 1, releasePolicy);
  try { out.append(bytes, start, count); return out; }
  catch (error) { out.close(); throw error; }
}
export function fromHex(text: string): Bytes {
  if (text.byteLength % 2 !== 0) throw new Error("TLS_HEX");
  const out = new Bytes(text.byteLength > 0 ? text.byteLength / 2 : 1);
  for (let i = 0; i < text.byteLength; i = i + 2) {
    let value = 0;
    for (let j = 0; j < 2; j++) {
      const c = text.byteAt(i + j);
      const n = c >= 48 && c <= 57 ? c - 48 : c >= 97 && c <= 102 ? c - 87 : c >= 65 && c <= 70 ? c - 55 : -1;
      if (n < 0) { out.close(); throw new Error("TLS_HEX"); }
      value = value * 16 + n;
    }
    out.push(value);
  }
  return out;
}
/** Fixed-length comparison: no content-dependent exit. Length is public. */
export function constantTimeEqual(a: Bytes, b: Bytes): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff = diff | (a.at(i) ^ b.at(i));
  return diff === 0;
}
export function read32(bytes: Bytes, offset: number): number {
  return ((bytes.at(offset) << 24) | (bytes.at(offset + 1) << 16) | (bytes.at(offset + 2) << 8) | bytes.at(offset + 3)) >>> 0;
}
export function write32(bytes: Bytes, offset: number, word: number): void {
  setByte(bytes, offset, word >>> 24);
  setByte(bytes, offset + 1, word >>> 16);
  setByte(bytes, offset + 2, word >>> 8);
  setByte(bytes, offset + 3, word);
}
const SHA_CONSTANTS = fromHex(
  "428a2f9871374491b5c0fbcfe9b5dba53956c25b59f111f1923f82a4ab1c5ed5" +
  "d807aa9812835b01243185be550c7dc372be5d7480deb1fe9bdc06a7c19bf174" +
  "e49b69c1efbe47860fc19dc6240ca1cc2de92c6f4a7484aa5cb0a9dc76f988da" +
  "983e5152a831c66db00327c8bf597fc7c6e00bf3d5a7914706ca635114292967" +
  "27b70a852e1b21384d2c6dfc53380d13650a7354766a0abb81c2c92e92722c85" +
  "a2bfe8a1a81a664bc24b8b70c76c51a3d192e819d6990624f40e3585106aa070" +
  "19a4c1161e376c082748774c34b0bcb5391c0cb34ed8aa4a5b9cca4f682e6ff3" +
  "748f82ee78a5636f84c878148cc7020890befffaa4506cebbef9a3f7c67178f2"
);
export const SHA_INITIAL_STATE = fromHex("6a09e667bb67ae853c6ef372a54ff53a510e527f9b05688c1f83d9ab5be0cd19");
/** Round constants as native words, then the 64-word schedule (crypto-raw.ts). */
const SHA_SOFTWARE_CONTEXT = shaSoftwareContext();
function shaSoftwareContext(): Bytes {
  const context = zeroBytes(512, "erase");
  for (let t = 0; t < 64; t++) mem.writeU32(context.data, t * 4, read32(SHA_CONSTANTS, t * 4));
  return context;
}
const callSha256Raw = foreign.indirect<(state: ptr, data: ptr, blocks: i32, context: ptr) => void>();
const sha256RawAddress = foreign.addressOf(sha256BlocksRaw);

export function compressSha256(state: ptr, data: ptr, blocks: number): void {
  if (HARDWARE_SHA256) cpu.sha256Blocks(state, data, blocks);
  else callSha256Raw(sha256RawAddress, state, data, blocks, SHA_SOFTWARE_CONTEXT.data);
}

/**
 * FIPS 180-4 SHA-256: whole blocks straight from the input, then the padded
 * tail (one or two blocks). The padded length must fit MAX_BYTES, the bound of
 * every owned buffer.
 */
export function sha256(input: Bytes): Bytes {
  if (input.data === 0) throw new Error("HTTP_BYTES_RANGE");
  if (((input.length + 9 + 63) >>> 6) * 64 > MAX_BYTES) throw new Error("HTTP_BODY_LIMIT");
  // The input may be a key or key-derived value: state and tail erase on release.
  const state = copyBytes(SHA_INITIAL_STATE, 0, -1, "erase");
  try {
    const whole = input.length >>> 6;
    const rest = input.length & 63;
    compressSha256(state.data, input.data, whole);
    const tail = zeroBytes(128, "erase");
    try {
      mem.copy(tail.data, mem.addr(input.data) + whole * 64, rest);
      mem.writeU8(tail.data, rest, 128);
      const tailBlocks = rest < 56 ? 1 : 2;
      // Owned Bytes stay below 2^32 bits, so the high length word is zero.
      write32(tail, tailBlocks * 64 - 4, input.length * 8);
      compressSha256(state.data, tail.data, tailBlocks);
      return state;
    } finally { tail.close(); }
  } catch (error) { state.close(); throw error; }
}

export function hmacSha256(key: Bytes, message: Bytes): Bytes {
  const normalized = key.length > 64 ? sha256(key) : copyBytes(key, 0, -1, "erase");
  try {
    const inner = new Bytes(64 + message.length, "erase");
    try {
      const outer = new Bytes(96, "erase");
      try {
        for (let i = 0; i < 64; i++) {
          const value = i < normalized.length ? normalized.at(i) : 0;
          inner.push(value ^ 0x36); outer.push(value ^ 0x5C);
        }
        inner.append(message);
        const digest = sha256(inner);
        try { outer.append(digest); return sha256(outer); }
        finally { digest.close(); }
      } finally { outer.close(); }
    } finally { inner.close(); }
  } finally { normalized.close(); }
}

export function tlsPrf(secret: Bytes, label: string, seed: Bytes, length: number): Bytes {
  if (length < 0 || length > 512) throw new Error("TLS_PRF_LENGTH");
  const joined = new Bytes(label.byteLength > 0 ? label.byteLength : 1, "erase");
  try {
    for (let i = 0; i < label.byteLength; i++) joined.push(label.byteAt(i));
    joined.append(seed);
    const out = new Bytes(length > 0 ? length : 1, "erase");
    try {
      let a = hmacSha256(secret, joined);
      try {
        while (out.length < length) {
          const blockInput = copyBytes(a, 0, -1, "erase");
          try {
            blockInput.append(joined);
            const block = hmacSha256(secret, blockInput);
            try { const remaining = length - out.length; out.append(block, 0, remaining < 32 ? remaining : 32); }
            finally { block.close(); }
          } finally { blockInput.close(); }
          const next = hmacSha256(secret, a); a.close(); a = next;
        }
        return out;
      } finally { a.close(); }
    } catch (error) { out.close(); throw error; }
  } finally { joined.close(); }
}
/** Round keys (176 bytes, what the kernels read), then the software engine's scratch. */
const AES_CONTEXT_BYTES = 256;
const callExpandRaw = foreign.indirect<(key: ptr, context: ptr) => void>();
const callEncryptRaw = foreign.indirect<(context: ptr, input: ptr, output: ptr) => void>();
const callStreamRaw = foreign.indirect<(first: ptr, second: ptr, data: ptr, length: i32) => void>();
const expandRawAddress = foreign.addressOf(aes128ExpandKeyRaw);
const encryptRawAddress = foreign.addressOf(aes128EncryptRaw);
const ctrRawAddress = foreign.addressOf(aes128CtrRaw);
const ghashRawAddress = foreign.addressOf(ghashRaw);

function encryptBlock(context: ptr, input: ptr, output: ptr): void {
  if (HARDWARE_AES) cpu.aes128EncryptBlock(context, input, output);
  else callEncryptRaw(encryptRawAddress, context, input, output);
}
function counterMode(context: ptr, counter: ptr, data: ptr, length: number): void {
  if (HARDWARE_AES) cpu.aes128Ctr(context, counter, data, length);
  else callStreamRaw(ctrRawAddress, context, counter, data, length);
}
function ghashInto(h: ptr, acc: ptr, data: ptr, length: number): void {
  if (HARDWARE_AES) cpu.ghash(h, acc, data, length);
  else callStreamRaw(ghashRawAddress, h, acc, data, length);
}

/** AES-128 key schedule. Caller must close the schedule. */
export class Aes128 {
  schedule: Bytes;
  constructor(key: Bytes) {
    if (key.length !== 16) throw new Error("TLS_AES_KEY");
    this.schedule = zeroBytes(AES_CONTEXT_BYTES, "erase");
    if (HARDWARE_AES) cpu.aes128ExpandKey(key.data, this.schedule.data);
    else callExpandRaw(expandRawAddress, key.data, this.schedule.data);
  }
  /** The live schedule for a kernel; a closed key fails like `encrypt`. */
  scheduleAddress(): ptr {
    if (this.schedule.data === 0) throw new Error("TLS_AES_BLOCK");
    return this.schedule.data;
  }
  encrypt(block: Bytes): Bytes {
    if (block.length !== 16 || this.schedule.data === 0) throw new Error("TLS_AES_BLOCK");
    const out = zeroBytes(16, "erase");
    encryptBlock(this.schedule.data, block.data, out.data);
    return out;
  }
  close(): void { this.schedule.close(); }
}

/** S = GHASH_H(A, C, lengths); tag = E(J0) ^ S with J0 = nonce || 1. */
function gcmTag(aes: Aes128, nonce: Bytes, aad: Bytes, cipher: Bytes): Bytes {
  if (nonce.length !== 12) throw new Error("TLS_GCM_NONCE");
  const schedule = aes.scheduleAddress();
  const state = zeroBytes(16, "erase");
  try {
    const block = zeroBytes(16, "erase");
    try {
      const h = zeroBytes(16, "erase");
      try {
        encryptBlock(schedule, block.data, h.data);
        ghashInto(h.data, state.data, aad.data, aad.length);
        ghashInto(h.data, state.data, cipher.data, cipher.length);
        write32(block, 4, aad.length * 8); write32(block, 12, cipher.length * 8);
        ghashInto(h.data, state.data, block.data, 16);
        mem.copy(block.data, nonce.data, 12);
        write32(block, 12, 1);
        encryptBlock(schedule, block.data, block.data);
        for (let i = 0; i < 16; i++) mem.writeU8(state.data, i, mem.readU8(state.data, i) ^ mem.readU8(block.data, i));
        return state;
      } finally { h.close(); }
    } finally { block.close(); }
  } catch (error) { state.close(); throw error; }
}
/** `reserve` extra capacity lets the sealer append the tag without regrowing. */
function gcmCtr(aes: Aes128, nonce: Bytes, input: Bytes, reserve: number = 0): Bytes {
  if (nonce.length !== 12) throw new Error("TLS_GCM_NONCE");
  const schedule = aes.scheduleAddress();
  const out = new Bytes(input.length + reserve > 0 ? input.length + reserve : 1, "erase");
  try {
    if (input.length > 0) out.append(input); // a closed input is empty
    const counter = zeroBytes(16, "erase");
    try {
      mem.copy(counter.data, nonce.data, 12);
      write32(counter, 12, 2);
      counterMode(schedule, counter.data, out.data, out.length);
    } finally { counter.close(); }
    return out;
  } catch (error) { out.close(); throw error; }
}
export function gcmSeal(aes: Aes128, nonce: Bytes, aad: Bytes, plaintext: Bytes): Bytes {
  const cipher = gcmCtr(aes, nonce, plaintext, 16);
  try {
    const tag = gcmTag(aes, nonce, aad, cipher);
    try { cipher.append(tag); return cipher; }
    finally { tag.close(); }
  } catch (error) { cipher.close(); throw error; }
}
export function gcmOpen(aes: Aes128, nonce: Bytes, aad: Bytes, sealed: Bytes): Bytes {
  if (sealed.length < 16) throw new Error("TLS_BAD_RECORD_MAC");
  const cipher = copyBytes(sealed, 0, sealed.length - 16);
  try {
    const supplied = copyBytes(sealed, sealed.length - 16, 16);
    try {
      const expected = gcmTag(aes, nonce, aad, cipher);
      try {
        if (!constantTimeEqual(supplied, expected)) throw new Error("TLS_BAD_RECORD_MAC");
        // Authenticate the entire record before allocating/releasing plaintext.
        return gcmCtr(aes, nonce, cipher);
      } finally { expected.close(); }
    } finally { supplied.close(); }
  } finally { cipher.close(); }
}
