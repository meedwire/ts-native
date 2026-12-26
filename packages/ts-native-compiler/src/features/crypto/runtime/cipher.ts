/**
 * native:crypto ciphers and RSA public encryption over the TLS core (one copy):
 * createCipheriv / createDecipheriv for aes-128-gcm (Aes128 + gcmSeal/gcmOpen)
 * and publicEncrypt with PKCS#1 v1.5 or OAEP-SHA1 padding (rsaPublicOperation).
 * The GCM IV is 12 bytes; other ciphers and IV lengths throw Node's errors.
 */
import { Bytes } from "../../tls/runtime/core/bytes";
import { Aes128, gcmOpen, gcmSeal } from "../../tls/runtime/core/tls/crypto";
import { randomBytes as __ntsc_crypto_cipher_random } from "../../tls/runtime/core/random";
import { rsaModulusLength, rsaPublicOperation } from "../../tls/runtime/core/tls/rsa";
import { parseX509Certificate } from "../../tls/runtime/core/tls/x509";
import { __ntsc_crypto_Sha1 } from "./digests";
import { __ntsc_crypto_bytes, __ntsc_crypto_text } from "./byte-string";
import { __ntsc_x509_pem_blocks } from "./x509";
import { __ntsc_buffer_Buffer, __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { __ntsc_errors_invalid_arg_type } from "native:errors";
import { __ntsc_json_plain_get_property_api } from "native:ts";
import { stringFromByte as __ntsc_cipher_byte } from "native:string";

function __ntsc_cipher_error(code: string, message: string): Error {
  const error = new Error(message);
  (error as unknown as Record<string, unknown>)["code"] = code;
  return error;
}

function __ntsc_cipher_range_error(code: string, message: string): RangeError {
  const error = new RangeError(message);
  (error as unknown as Record<string, unknown>)["code"] = code;
  return error;
}

function __ntsc_cipher_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  (error as unknown as Record<string, unknown>)["code"] = code;
  return error;
}

/** A string (utf8, or `encoding`) or a view as a byte string; the error names the argument as Node does. */
function __ntsc_cipher_input(data: unknown, encoding: unknown, name: string): string {
  if (typeof data === "string") return __ntsc_buffer_encode_byte_string(data, typeof encoding === "string" ? encoding : undefined);
  if (data instanceof Uint8Array) return __ntsc_buffer_byte_string(data);
  throw __ntsc_errors_invalid_arg_type(name, "of type string or an instance of ArrayBuffer, Buffer, TypedArray, or DataView", data);
}

function __ntsc_cipher_output(text: string, encoding: unknown): unknown {
  const buffer = __ntsc_buffer_from_byte_string(text);
  if (typeof encoding === "string" && encoding !== "buffer") return buffer.toString(encoding);
  return buffer;
}

/** Node's Cipheriv/Decipheriv for aes-128-gcm. Output is the CTR stream of everything so far, handed out as it grows. */
export class __ntsc_crypto_Cipheriv {
  __ntsc_key: string;
  __ntsc_iv: string;
  __ntsc_decrypt: boolean;
  __ntsc_aad: string;
  __ntsc_input: string;
  __ntsc_emitted: number;
  __ntsc_tag: string;
  __ntsc_finished: boolean;
  constructor(algorithm: unknown, key: unknown, iv: unknown, decrypt: boolean) {
    if (typeof algorithm !== "string") throw __ntsc_errors_invalid_arg_type("cipher", "of type string", algorithm);
    if (algorithm.toLowerCase() !== "aes-128-gcm") throw __ntsc_cipher_error("ERR_CRYPTO_UNKNOWN_CIPHER", "Unknown cipher");
    this.__ntsc_key = __ntsc_cipher_input(key, undefined, "key");
    if (this.__ntsc_key.byteLength !== 16) throw __ntsc_cipher_range_error("ERR_CRYPTO_INVALID_KEYLEN", "Invalid key length");
    this.__ntsc_iv = __ntsc_cipher_input(iv, undefined, "iv");
    if (this.__ntsc_iv.byteLength !== 12) throw __ntsc_cipher_type_error("ERR_CRYPTO_INVALID_IV", "Invalid initialization vector");
    this.__ntsc_decrypt = decrypt;
    this.__ntsc_aad = "";
    this.__ntsc_input = "";
    this.__ntsc_emitted = 0;
    this.__ntsc_tag = "";
    this.__ntsc_finished = false;
  }
  setAAD(buffer: unknown, _options?: unknown): this {
    this.__ntsc_aad += __ntsc_cipher_input(buffer, undefined, "buffer");
    return this;
  }
  setAutoPadding(_autoPadding?: boolean): this {
    return this;
  }
  setAuthTag(tag: unknown): this {
    this.__ntsc_tag = __ntsc_cipher_input(tag, undefined, "buffer");
    return this;
  }
  getAuthTag(): __ntsc_buffer_Buffer {
    if (this.__ntsc_decrypt || !this.__ntsc_finished) {
      throw __ntsc_cipher_error("ERR_CRYPTO_INVALID_STATE", "Invalid state for operation getAuthTag");
    }
    return __ntsc_buffer_from_byte_string(this.__ntsc_tag);
  }
  /** The CTR stream of all input so far (GCM keystream from counter 2), as a byte string. */
  __ntsc_stream(): string {
    const aes = new Aes128(__ntsc_crypto_bytes(this.__ntsc_key));
    const nonce = __ntsc_crypto_bytes(this.__ntsc_iv);
    const aad = __ntsc_crypto_bytes(this.__ntsc_aad);
    const input = __ntsc_crypto_bytes(this.__ntsc_input);
    try {
      const sealed = gcmSeal(aes, nonce, aad, input);
      const text = __ntsc_crypto_text(sealed);
      sealed.close();
      if (!this.__ntsc_decrypt) this.__ntsc_tag = text.byteSlice(text.byteLength - 16);
      return text.byteSlice(0, text.byteLength - 16);
    } finally {
      aes.close(); nonce.close(); aad.close(); input.close();
    }
  }
  update(data: unknown, inputEncoding?: unknown, outputEncoding?: unknown): unknown {
    if (this.__ntsc_finished) throw __ntsc_cipher_error("ERR_CRYPTO_INVALID_STATE", "Invalid state for operation update");
    this.__ntsc_input += __ntsc_cipher_input(data, inputEncoding, "data");
    // CTR: the output of a prefix is the prefix of the output (sealing the
    // ciphertext of a decryption gives the plaintext back the same way).
    const stream = this.__ntsc_stream();
    const out = stream.byteSlice(this.__ntsc_emitted);
    this.__ntsc_emitted = stream.byteLength;
    return __ntsc_cipher_output(out, outputEncoding);
  }
  final(outputEncoding?: unknown): unknown {
    if (this.__ntsc_finished) throw __ntsc_cipher_error("ERR_CRYPTO_INVALID_STATE", "Invalid state for operation final");
    this.__ntsc_finished = true;
    if (!this.__ntsc_decrypt) {
      this.__ntsc_stream();
      return __ntsc_cipher_output("", outputEncoding);
    }
    // Decryption authenticates the whole ciphertext against the tag.
    const aes = new Aes128(__ntsc_crypto_bytes(this.__ntsc_key));
    const nonce = __ntsc_crypto_bytes(this.__ntsc_iv);
    const aad = __ntsc_crypto_bytes(this.__ntsc_aad);
    const sealed = __ntsc_crypto_bytes(this.__ntsc_input + this.__ntsc_tag);
    try {
      gcmOpen(aes, nonce, aad, sealed).close();
    } catch (error) {
      throw new Error("Unsupported state or unable to authenticate data");
    } finally {
      aes.close(); nonce.close(); aad.close(); sealed.close();
    }
    return __ntsc_cipher_output("", outputEncoding);
  }
}

export function __ntsc_crypto_createCipheriv(algorithm: unknown, key: unknown, iv: unknown, _options?: unknown): __ntsc_crypto_Cipheriv {
  return new __ntsc_crypto_Cipheriv(algorithm, key, iv, false);
}

export function __ntsc_crypto_createDecipheriv(algorithm: unknown, key: unknown, iv: unknown, _options?: unknown): __ntsc_crypto_Cipheriv {
  return new __ntsc_crypto_Cipheriv(algorithm, key, iv, true);
}

/** The ciphers createCipheriv accepts. */
export function __ntsc_crypto_getCiphers(): string[] {
  return ["aes-128-gcm"];
}

const __NTSC_RSA_PKCS1_PADDING = 1;
const __NTSC_RSA_NO_PADDING = 3;
const __NTSC_RSA_PKCS1_OAEP_PADDING = 4;

/** Byte values as a byte string (a literal above 127 would be UTF-8). */
function __ntsc_cipher_bytes_of(values: number[]): string {
  let out = "";
  let i = 0;
  while (i < values.length) {
    out += __ntsc_cipher_byte(values[i]!);
    i += 1;
  }
  return out;
}

/** DER length octets. */
function __ntsc_cipher_der_length(length: number): string {
  if (length < 128) return __ntsc_cipher_byte(length);
  if (length < 256) return __ntsc_cipher_byte(129) + __ntsc_cipher_byte(length);
  return __ntsc_cipher_byte(130) + __ntsc_cipher_byte((length >> 8) & 255) + __ntsc_cipher_byte(length & 255);
}

/** The SubjectPublicKeyInfo DER of a key: a certificate, a PUBLIC KEY, or an RSA PUBLIC KEY (PKCS#1) wrapped. */
function __ntsc_cipher_public_spki(key: unknown): string {
  const material = typeof key === "object" && key !== null && !(key instanceof Uint8Array)
    ? __ntsc_json_plain_get_property_api<unknown>(key, "key")
    : key;
  const text = __ntsc_cipher_input(material, undefined, "key");
  const certs = __ntsc_x509_pem_blocks(text, "CERTIFICATE");
  if (certs.length > 0) {
    const cert = parseX509Certificate(certs[0]!, true);
    try {
      const spki = cert.spkiDer();
      const out = __ntsc_crypto_text(spki);
      spki.close();
      return out;
    } finally {
      cert.close();
      let i = 0;
      while (i < certs.length) { certs[i]!.close(); i += 1; }
    }
  }
  const publicKeys = __ntsc_x509_pem_blocks(text, "PUBLIC KEY");
  if (publicKeys.length > 0) {
    const out = __ntsc_crypto_text(publicKeys[0]!);
    publicKeys[0]!.close();
    return out;
  }
  const rsaKeys = __ntsc_x509_pem_blocks(text, "RSA PUBLIC KEY");
  if (rsaKeys.length > 0) {
    const pkcs1 = __ntsc_crypto_text(rsaKeys[0]!);
    rsaKeys[0]!.close();
    // SEQUENCE { SEQUENCE { rsaEncryption, NULL }, BIT STRING { 0, pkcs1 } }
    const algorithm = __ntsc_cipher_bytes_of([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
    const bits = "\x03" + __ntsc_cipher_der_length(pkcs1.byteLength + 1) + "\x00" + pkcs1;
    const body = algorithm + bits;
    return "\x30" + __ntsc_cipher_der_length(body.byteLength) + body;
  }
  throw __ntsc_cipher_error("ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
}

/** MGF1 with SHA-1 (RFC 8017 B.2.1). */
function __ntsc_cipher_mgf1(seed: string, length: number): string {
  let out = "";
  let counter = 0;
  while (out.byteLength < length) {
    const hash = new __ntsc_crypto_Sha1();
    const input = __ntsc_crypto_bytes(seed + __ntsc_cipher_byte((counter >> 24) & 255) + __ntsc_cipher_byte((counter >> 16) & 255) +
      __ntsc_cipher_byte((counter >> 8) & 255) + __ntsc_cipher_byte(counter & 255));
    hash.update(input);
    input.close();
    const digest = hash.digest();
    out += __ntsc_crypto_text(digest);
    digest.close();
    counter += 1;
  }
  return out.byteSlice(0, length);
}

function __ntsc_cipher_xor(a: string, b: string): string {
  let out = "";
  let i = 0;
  while (i < a.byteLength) {
    out += __ntsc_cipher_byte(a.byteAt(i) ^ b.byteAt(i));
    i += 1;
  }
  return out;
}

/** `length` random bytes, none of them zero (the PKCS#1 v1.5 padding string). */
function __ntsc_cipher_nonzero_random(length: number): string {
  let out = "";
  while (out.byteLength < length) {
    const bytes = __ntsc_crypto_cipher_random(length);
    let i = 0;
    while (i < bytes.length && out.byteLength < length) {
      const value = bytes.at(i);
      if (value !== 0) out += __ntsc_cipher_byte(value);
      i += 1;
    }
    bytes.close();
  }
  return out;
}

/** publicEncrypt(key, buffer): RSAES-OAEP (SHA-1, default) or RSAES-PKCS1-v1_5, as OpenSSL does. */
export function __ntsc_crypto_publicEncrypt(key: unknown, buffer: unknown): __ntsc_buffer_Buffer {
  const spkiText = __ntsc_cipher_public_spki(key);
  const paddingOption = typeof key === "object" && key !== null && !(key instanceof Uint8Array)
    ? __ntsc_json_plain_get_property_api<unknown>(key, "padding")
    : undefined;
  const padding = typeof paddingOption === "number" ? paddingOption : __NTSC_RSA_PKCS1_OAEP_PADDING;
  const message = __ntsc_cipher_input(buffer, undefined, "buffer");
  const spki = __ntsc_crypto_bytes(spkiText);
  try {
    const k = rsaModulusLength(spki);
    let encoded = "";
    if (padding === __NTSC_RSA_PKCS1_PADDING) {
      if (message.byteLength > k - 11) throw __ntsc_cipher_error("ERR_OSSL_RSA_DATA_TOO_LARGE_FOR_KEY_SIZE", "error:0200006E:rsa routines::data too large for key size");
      encoded = "\x00\x02" + __ntsc_cipher_nonzero_random(k - message.byteLength - 3) + "\x00" + message;
    } else if (padding === __NTSC_RSA_PKCS1_OAEP_PADDING) {
      const hLen = 20;
      if (message.byteLength > k - 2 * hLen - 2) throw __ntsc_cipher_error("ERR_OSSL_RSA_DATA_TOO_LARGE_FOR_KEY_SIZE", "error:0200006E:rsa routines::data too large for key size");
      const empty = new __ntsc_crypto_Sha1();
      const labelHash = empty.digest();
      let db = __ntsc_crypto_text(labelHash);
      labelHash.close();
      while (db.byteLength < k - hLen - 1 - message.byteLength - 1) db += "\x00";
      db += "\x01" + message;
      const seedBytes = __ntsc_crypto_cipher_random(hLen);
      const seed = __ntsc_crypto_text(seedBytes);
      seedBytes.close();
      const maskedDb = __ntsc_cipher_xor(db, __ntsc_cipher_mgf1(seed, db.byteLength));
      const maskedSeed = __ntsc_cipher_xor(seed, __ntsc_cipher_mgf1(maskedDb, hLen));
      encoded = "\x00" + maskedSeed + maskedDb;
    } else if (padding === __NTSC_RSA_NO_PADDING) {
      if (message.byteLength !== k) throw __ntsc_cipher_error("ERR_OSSL_RSA_DATA_TOO_LARGE_FOR_MODULUS", "error:0200006E:rsa routines::data too large for modulus");
      encoded = message;
    } else {
      throw __ntsc_cipher_error("ERR_OSSL_RSA_UNKNOWN_PADDING_TYPE", "error:1C8000A5:Provider routines::illegal or unsupported padding mode");
    }
    const input = __ntsc_crypto_bytes(encoded);
    try {
      const result = rsaPublicOperation(spki, input);
      if (result === null) throw __ntsc_cipher_error("ERR_OSSL_RSA_DATA_TOO_LARGE_FOR_MODULUS", "error:0200006E:rsa routines::data too large for modulus");
      const out = __ntsc_buffer_from_byte_string(__ntsc_crypto_text(result));
      result.close();
      return out;
    } finally { input.close(); }
  } finally { spki.close(); }
}
