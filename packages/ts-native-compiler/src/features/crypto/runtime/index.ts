/**
 * native:crypto's Node API (lib/crypto.js, lib/internal/crypto/hash.js,
 * random.js): createHash/createHmac (md5, sha1, sha256, sha384, sha512 and
 * their RSA- / SHA- spellings), randomBytes, randomUUID, randomInt,
 * timingSafeEqual, getHashes, getFips and constants. Woven only when a source
 * imports these (the hardware kernels of `import { crypto }` need no runtime).
 * SHA-256 is the TLS core's (hardware kernel when present); the others are
 * digests.ts. Errors carry Node's messages and codes.
 */
import { Bytes } from "../../tls/runtime/core/bytes";
import { sha256 } from "../../tls/runtime/core/tls/crypto";
import { randomBytes as __ntsc_crypto_random } from "../../tls/runtime/core/random";
import { __ntsc_crypto_Md5, __ntsc_crypto_Sha1, __ntsc_crypto_Sha512 } from "./digests";
import { __ntsc_crypto_constants } from "./constants";
import { __ntsc_crypto_bytes, __ntsc_crypto_text } from "./byte-string";
import { __ntsc_crypto_KeyObject, __ntsc_crypto_X509Certificate } from "./x509";
import {
  __ntsc_crypto_Cipheriv, __ntsc_crypto_createCipheriv, __ntsc_crypto_createDecipheriv, __ntsc_crypto_getCiphers, __ntsc_crypto_publicEncrypt,
} from "./cipher";
import { __ntsc_buffer_Buffer, __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { __ntsc_errors_invalid_arg_type, __ntsc_errors_out_of_range } from "native:errors";
import { __ntsc_process_set_immediate } from "native:process";
import "native:string";

function __ntsc_crypto_error(code: string, message: string): Error {
  const error = new Error(message);
  (error as unknown as Record<string, unknown>)["code"] = code;
  return error;
}

function __ntsc_crypto_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  (error as unknown as Record<string, unknown>)["code"] = code;
  return error;
}

/** Bytes as a Buffer. */
function __ntsc_crypto_buffer(bytes: Bytes): __ntsc_buffer_Buffer {
  return __ntsc_buffer_from_byte_string(__ntsc_crypto_text(bytes));
}

/** Hash#update's data: a string in `encoding` (utf8 by default) or a view's bytes. */
function __ntsc_crypto_input(data: unknown, encoding: unknown, name: string): Bytes {
  if (typeof data === "string") {
    return __ntsc_crypto_bytes(__ntsc_buffer_encode_byte_string(data, typeof encoding === "string" ? encoding : undefined));
  }
  if (data instanceof Uint8Array) return __ntsc_crypto_bytes(__ntsc_buffer_byte_string(data));
  throw __ntsc_errors_invalid_arg_type(name, "of type string or an instance of Buffer, TypedArray, or DataView", data);
}

/** digest(encoding): a string in a known encoding, else the Buffer (as Node: an unknown encoding is ignored). */
function __ntsc_crypto_output(bytes: Bytes, encoding: unknown): unknown {
  const buffer = __ntsc_crypto_buffer(bytes);
  bytes.close();
  if (typeof encoding !== "string") return buffer;
  const normalized = encoding.toLowerCase();
  if (normalized === "hex" || normalized === "base64" || normalized === "base64url" || normalized === "latin1" ||
    normalized === "binary" || normalized === "utf8" || normalized === "utf-8" || normalized === "ascii" ||
    normalized === "ucs2" || normalized === "ucs-2" || normalized === "utf16le" || normalized === "utf-16le") {
    return buffer.toString(normalized);
  }
  return buffer;
}

/** OpenSSL's name for a digest Node accepts, or "" (sha256, SHA256, RSA-SHA256, sha-256...). */
function __ntsc_crypto_digest_name(algorithm: string): string {
  let name = algorithm.toLowerCase();
  if (name.startsWith("rsa-")) name = name.byteSlice(4);
  if (name === "sha-1") name = "sha1";
  else if (name === "sha-256") name = "sha256";
  else if (name === "sha-384") name = "sha384";
  else if (name === "sha-512") name = "sha512";
  if (name === "md5" || name === "sha1" || name === "sha256" || name === "sha384" || name === "sha512") return name;
  return "";
}

/** One incremental digest of a supported algorithm. */
class __ntsc_crypto_Digest {
  name: string;
  sha1: __ntsc_crypto_Sha1 | null;
  md5: __ntsc_crypto_Md5 | null;
  sha512: __ntsc_crypto_Sha512 | null;
  /** SHA-256 over the whole input at the end (the TLS core's one-shot kernel). */
  pending: Bytes | null;
  constructor(name: string) {
    this.name = name;
    this.sha1 = name === "sha1" ? new __ntsc_crypto_Sha1() : null;
    this.md5 = name === "md5" ? new __ntsc_crypto_Md5() : null;
    this.sha512 = name === "sha512" ? new __ntsc_crypto_Sha512(512) : name === "sha384" ? new __ntsc_crypto_Sha512(384) : null;
    this.pending = name === "sha256" ? new Bytes() : null;
  }
  blockSize(): number {
    return this.name === "sha384" || this.name === "sha512" ? 128 : 64;
  }
  update(data: Bytes): void {
    if (this.sha1 !== null) this.sha1.update(data);
    else if (this.md5 !== null) this.md5.update(data);
    else if (this.sha512 !== null) this.sha512.update(data);
    else if (this.pending !== null) this.pending.append(data);
  }
  digest(): Bytes {
    if (this.sha1 !== null) return this.sha1.digest();
    if (this.md5 !== null) return this.md5.digest();
    if (this.sha512 !== null) return this.sha512.digest();
    const all = this.pending!;
    this.pending = null;
    try { return sha256(all); }
    finally { all.close(); }
  }
  /** A digest in the same state (Hash#copy). */
  copy(): __ntsc_crypto_Digest {
    const twin = new __ntsc_crypto_Digest(this.name);
    if (this.sha1 !== null) twin.sha1 = __ntsc_crypto_copy_sha1(this.sha1);
    else if (this.md5 !== null) twin.md5 = __ntsc_crypto_copy_md5(this.md5);
    else if (this.sha512 !== null) twin.sha512 = __ntsc_crypto_copy_sha512(this.sha512);
    else if (this.pending !== null) twin.pending!.append(this.pending);
    return twin;
  }
}

function __ntsc_crypto_copy_block(from: { block: number[]; used: number; total: number }, to: { block: number[]; used: number; total: number }): void {
  for (let i = 0; i < from.block.length; i++) to.block[i] = from.block[i];
  to.used = from.used;
  to.total = from.total;
}
function __ntsc_crypto_copy_sha1(from: __ntsc_crypto_Sha1): __ntsc_crypto_Sha1 {
  const to = new __ntsc_crypto_Sha1();
  for (let i = 0; i < 5; i++) to.h[i] = from.h[i];
  __ntsc_crypto_copy_block(from.buffer, to.buffer);
  return to;
}
function __ntsc_crypto_copy_md5(from: __ntsc_crypto_Md5): __ntsc_crypto_Md5 {
  const to = new __ntsc_crypto_Md5();
  for (let i = 0; i < 4; i++) to.h[i] = from.h[i];
  __ntsc_crypto_copy_block(from.buffer, to.buffer);
  return to;
}
function __ntsc_crypto_copy_sha512(from: __ntsc_crypto_Sha512): __ntsc_crypto_Sha512 {
  const to = new __ntsc_crypto_Sha512(from.outLength === 48 ? 384 : 512);
  for (let i = 0; i < 8; i++) { to.hi[i] = from.hi[i]; to.lo[i] = from.lo[i]; }
  __ntsc_crypto_copy_block(from.buffer, to.buffer);
  return to;
}

/** Node's Hash: update(data, inputEncoding?) and digest(outputEncoding?), once; copy() before it. */
export class __ntsc_crypto_Hash {
  __ntsc_digest: __ntsc_crypto_Digest;
  __ntsc_finalized: boolean;
  constructor(algorithm: unknown, _options?: unknown) {
    if (typeof algorithm !== "string") throw __ntsc_errors_invalid_arg_type("algorithm", "of type string", algorithm);
    const name = __ntsc_crypto_digest_name(algorithm);
    if (name === "") throw new Error("Digest method not supported");
    this.__ntsc_digest = new __ntsc_crypto_Digest(name);
    this.__ntsc_finalized = false;
  }
  update(data: unknown, inputEncoding?: unknown): this {
    if (this.__ntsc_finalized) throw __ntsc_crypto_error("ERR_CRYPTO_HASH_FINALIZED", "Digest already called");
    const bytes = __ntsc_crypto_input(data, inputEncoding, "data");
    try { this.__ntsc_digest.update(bytes); }
    finally { bytes.close(); }
    return this;
  }
  digest(outputEncoding?: unknown): unknown {
    if (this.__ntsc_finalized) throw __ntsc_crypto_error("ERR_CRYPTO_HASH_FINALIZED", "Digest already called");
    this.__ntsc_finalized = true;
    return __ntsc_crypto_output(this.__ntsc_digest.digest(), outputEncoding);
  }
  copy(_options?: unknown): __ntsc_crypto_Hash {
    if (this.__ntsc_finalized) throw __ntsc_crypto_error("ERR_CRYPTO_HASH_FINALIZED", "Digest already called");
    const twin = new __ntsc_crypto_Hash(this.__ntsc_digest.name);
    twin.__ntsc_digest = this.__ntsc_digest.copy();
    return twin;
  }
}

/** Node's Hmac (RFC 2104): a second digest() gives "" (Node keeps no state for it). */
export class __ntsc_crypto_Hmac {
  __ntsc_inner: __ntsc_crypto_Digest;
  __ntsc_outer_key: Bytes;
  __ntsc_name: string;
  __ntsc_finalized: boolean;
  constructor(hmac: unknown, key: unknown, _options?: unknown) {
    if (typeof hmac !== "string") throw __ntsc_errors_invalid_arg_type("hmac", "of type string", hmac);
    if (typeof key !== "string" && !(key instanceof Uint8Array)) {
      throw __ntsc_errors_invalid_arg_type("key", "of type string or an instance of ArrayBuffer, Buffer, TypedArray, DataView, KeyObject, or CryptoKey", key);
    }
    const name = __ntsc_crypto_digest_name(hmac);
    if (name === "") throw __ntsc_crypto_type_error("ERR_CRYPTO_INVALID_DIGEST", "Invalid digest: " + hmac);
    this.__ntsc_name = name;
    this.__ntsc_finalized = false;
    const blockSize = new __ntsc_crypto_Digest(name).blockSize();
    let keyBytes = __ntsc_crypto_input(key, undefined, "key");
    if (keyBytes.length > blockSize) {
      const hashed = new __ntsc_crypto_Digest(name);
      hashed.update(keyBytes);
      keyBytes.close();
      keyBytes = hashed.digest();
    }
    const inner = new Bytes(blockSize);
    this.__ntsc_outer_key = new Bytes(blockSize);
    for (let i = 0; i < blockSize; i++) {
      const byte = i < keyBytes.length ? keyBytes.at(i) : 0;
      inner.push(byte ^ 0x36);
      this.__ntsc_outer_key.push(byte ^ 0x5c);
    }
    keyBytes.close();
    this.__ntsc_inner = new __ntsc_crypto_Digest(name);
    this.__ntsc_inner.update(inner);
    inner.close();
  }
  update(data: unknown, inputEncoding?: unknown): this {
    if (this.__ntsc_finalized) throw __ntsc_crypto_error("ERR_CRYPTO_HASH_FINALIZED", "Digest already called");
    const bytes = __ntsc_crypto_input(data, inputEncoding, "data");
    try { this.__ntsc_inner.update(bytes); }
    finally { bytes.close(); }
    return this;
  }
  digest(outputEncoding?: unknown): unknown {
    if (this.__ntsc_finalized) return __ntsc_crypto_output(new Bytes(), outputEncoding);
    this.__ntsc_finalized = true;
    const innerDigest = this.__ntsc_inner.digest();
    const outer = new __ntsc_crypto_Digest(this.__ntsc_name);
    outer.update(this.__ntsc_outer_key);
    outer.update(innerDigest);
    innerDigest.close();
    this.__ntsc_outer_key.close();
    return __ntsc_crypto_output(outer.digest(), outputEncoding);
  }
}

export function __ntsc_crypto_createHash(algorithm: unknown, options?: unknown): __ntsc_crypto_Hash {
  return new __ntsc_crypto_Hash(algorithm, options);
}

export function __ntsc_crypto_createHmac(hmac: unknown, key: unknown, options?: unknown): __ntsc_crypto_Hmac {
  return new __ntsc_crypto_Hmac(hmac, key, options);
}

/** The digests createHash accepts, as OpenSSL names them (a subset of Node's list: these are implemented). */
export function __ntsc_crypto_getHashes(): string[] {
  return ["RSA-MD5", "RSA-SHA1", "RSA-SHA256", "RSA-SHA384", "RSA-SHA512", "md5", "sha1", "sha256", "sha384", "sha512"];
}

const __NTSC_CRYPTO_MAX_RANDOM = 2147483647;

/** randomBytes(size[, callback]): with a callback the bytes arrive after this turn, as from Node's thread pool. */
export function __ntsc_crypto_randomBytes(size: unknown, callback?: unknown): __ntsc_buffer_Buffer | undefined {
  if (typeof size !== "number") throw __ntsc_errors_invalid_arg_type("size", "of type number", size);
  if (size !== size || size < 0 || size > __NTSC_CRYPTO_MAX_RANDOM) {
    throw __ntsc_errors_out_of_range("size", ">= 0 && <= " + __NTSC_CRYPTO_MAX_RANDOM, size);
  }
  if (callback !== undefined && typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
  const length = Math.floor(size);
  const make = (): __ntsc_buffer_Buffer => {
    const bytes = __ntsc_crypto_random(length);
    try { return __ntsc_crypto_buffer(bytes); }
    finally { bytes.close(); }
  };
  if (callback === undefined) return make();
  const done = callback as (error: Error | null, buffer?: __ntsc_buffer_Buffer) => void;
  __ntsc_process_set_immediate((): void => { done(null, make()); }, []);
  return undefined;
}

/** A version 4 UUID (RFC 9562). */
export function __ntsc_crypto_randomUUID(_options?: unknown): string {
  const bytes = __ntsc_crypto_random(16);
  const hex = "0123456789abcdef";
  let out = "";
  try {
    for (let i = 0; i < 16; i++) {
      let value = bytes.at(i);
      if (i === 6) value = (value & 0x0f) | 0x40;
      if (i === 8) value = (value & 0x3f) | 0x80;
      if (i === 4 || i === 6 || i === 8 || i === 10) out += "-";
      out += hex.charAt(Math.floor(value / 16)) + hex.charAt(value % 16);
    }
  } finally { bytes.close(); }
  return out;
}

/**
 * randomInt([min, ]max[, callback]): uniform in [min, max) by rejection over
 * 48 random bits, as lib/internal/crypto/random.js.
 */
export function __ntsc_crypto_randomInt(first: unknown, second?: unknown, third?: unknown): number | undefined {
  const minNotSpecified = second === undefined || typeof second === "function";
  const min = minNotSpecified ? 0 : first;
  const max = minNotSpecified ? first : second;
  const callback = minNotSpecified ? second : third;
  if (typeof min !== "number" || Math.floor(min) !== min || min < -9007199254740991 || min > 9007199254740991) {
    throw __ntsc_errors_invalid_arg_type("min", "a safe integer", min);
  }
  if (typeof max !== "number" || Math.floor(max) !== max || max < -9007199254740991 || max > 9007199254740991) {
    throw __ntsc_errors_invalid_arg_type("max", "a safe integer", max);
  }
  if (max <= min) {
    const error = new RangeError("The value of \"max\" is out of range. It must be greater than the value of \"min\" (" + min + "). Received " + max);
    (error as unknown as Record<string, unknown>)["code"] = "ERR_OUT_OF_RANGE";
    throw error;
  }
  const range = max - min;
  const RAND_MAX = 281474976710655;
  if (range > RAND_MAX) {
    const error = new RangeError("The value of \"max - min\" is out of range. It must be <= " + RAND_MAX + ". Received " + range);
    (error as unknown as Record<string, unknown>)["code"] = "ERR_OUT_OF_RANGE";
    throw error;
  }
  const limit = RAND_MAX - (RAND_MAX % range);
  const pick = (): number => {
    for (;;) {
      const bytes = __ntsc_crypto_random(6);
      let value = 0;
      try { for (let i = 0; i < 6; i++) value = value * 256 + bytes.at(i); }
      finally { bytes.close(); }
      if (value < limit) return min + (value % range);
    }
  };
  if (callback === undefined) return pick();
  if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
  const done = callback as (error: Error | null, value?: number) => void;
  __ntsc_process_set_immediate((): void => { done(null, pick()); }, []);
  return undefined;
}

/** timingSafeEqual(a, b): same length or ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH; every byte read. */
export function __ntsc_crypto_timingSafeEqual(a: unknown, b: unknown): boolean {
  if (!(a instanceof Uint8Array)) {
    throw __ntsc_crypto_type_error("ERR_INVALID_ARG_TYPE", "The \"buf1\" argument must be an instance of ArrayBuffer, Buffer, TypedArray, or DataView.");
  }
  if (!(b instanceof Uint8Array)) {
    throw __ntsc_crypto_type_error("ERR_INVALID_ARG_TYPE", "The \"buf2\" argument must be an instance of ArrayBuffer, Buffer, TypedArray, or DataView.");
  }
  if (a.byteLength !== b.byteLength) {
    const error = new RangeError("Input buffers must have the same byte length");
    (error as unknown as Record<string, unknown>)["code"] = "ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH";
    throw error;
  }
  const left = __ntsc_crypto_bytes(__ntsc_buffer_byte_string(a));
  const right = __ntsc_crypto_bytes(__ntsc_buffer_byte_string(b));
  let difference = 0;
  try { for (let i = 0; i < left.length; i++) difference |= left.at(i) ^ right.at(i); }
  finally { left.close(); right.close(); }
  return difference === 0;
}

/** No FIPS provider: 0. */
export function __ntsc_crypto_getFips(): number {
  return 0;
}

const __ntsc_crypto = {
  Hash: __ntsc_crypto_Hash,
  KeyObject: __ntsc_crypto_KeyObject,
  X509Certificate: __ntsc_crypto_X509Certificate,
  Cipheriv: __ntsc_crypto_Cipheriv,
  createCipheriv: __ntsc_crypto_createCipheriv,
  createDecipheriv: __ntsc_crypto_createDecipheriv,
  getCiphers: __ntsc_crypto_getCiphers,
  publicEncrypt: __ntsc_crypto_publicEncrypt,
  Hmac: __ntsc_crypto_Hmac,
  createHash: __ntsc_crypto_createHash,
  createHmac: __ntsc_crypto_createHmac,
  getHashes: __ntsc_crypto_getHashes,
  randomBytes: __ntsc_crypto_randomBytes,
  randomUUID: __ntsc_crypto_randomUUID,
  randomInt: __ntsc_crypto_randomInt,
  timingSafeEqual: __ntsc_crypto_timingSafeEqual,
  getFips: __ntsc_crypto_getFips,
  constants: __ntsc_crypto_constants,
};

export {
  __ntsc_crypto_Hash as Hash,
  __ntsc_crypto_KeyObject as KeyObject,
  __ntsc_crypto_X509Certificate as X509Certificate,
  __ntsc_crypto_Cipheriv as Cipheriv,
  __ntsc_crypto_createCipheriv as createCipheriv,
  __ntsc_crypto_createDecipheriv as createDecipheriv,
  __ntsc_crypto_getCiphers as getCiphers,
  __ntsc_crypto_publicEncrypt as publicEncrypt,
  __ntsc_crypto_Hmac as Hmac,
  __ntsc_crypto_createHash as createHash,
  __ntsc_crypto_createHmac as createHmac,
  __ntsc_crypto_getHashes as getHashes,
  __ntsc_crypto_randomBytes as randomBytes,
  __ntsc_crypto_randomUUID as randomUUID,
  __ntsc_crypto_randomInt as randomInt,
  __ntsc_crypto_timingSafeEqual as timingSafeEqual,
  __ntsc_crypto_getFips as getFips,
  __ntsc_crypto_constants as constants,
};
export default __ntsc_crypto;
