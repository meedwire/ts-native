/**
 * native:crypto signatures over the TLS core (one copy): createSign and
 * createVerify for RSA PKCS#1 v1.5 with SHA-256 (JWT's RS256). The private
 * operation is the TLS server's (constant time, blinded, checked before it is
 * returned); the public one is the certificate verifier's. Any other digest or
 * padding is refused: nothing is signed with something else than was asked for.
 */
import { Bytes } from "../../tls/runtime/core/bytes";
import { wipe } from "../../tls/runtime/core/tls/crypto";
import { rsaModulusLength, verifyRsaPkcs1v15Sha256 } from "../../tls/runtime/core/tls/rsa";
import { RsaPrivateKeyCt } from "../../tls/runtime/core/tls/rsa-sign-ct";
import { __ntsc_crypto_bytes, __ntsc_crypto_text } from "./byte-string";
import { __ntsc_cipher_error, __ntsc_cipher_input, __ntsc_cipher_output, __ntsc_cipher_public_spki, __ntsc_cipher_type_error } from "./cipher";
import { __ntsc_x509_pem_blocks, __ntsc_x509_pkcs1_to_pkcs8 } from "./x509";
import { __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string } from "native:buffer";
import { __ntsc_errors_invalid_arg_type } from "native:errors";
import { __ntsc_json_plain_get_property_api } from "native:ts";

const __NTSC_SIGN_PKCS1_PADDING = 1;

/** The names Node gives RSA with SHA-256; another digest is refused here, not replaced. */
function __ntsc_sign_check_algorithm(algorithm: unknown): void {
  if (typeof algorithm !== "string") throw __ntsc_errors_invalid_arg_type("algorithm", "of type string", algorithm);
  const name = algorithm.toLowerCase();
  if (name !== "rsa-sha256" && name !== "sha256") throw __ntsc_cipher_type_error("ERR_CRYPTO_INVALID_DIGEST", "Invalid digest");
}

/** Hash data of Sign/Verify#update: Node's message, without ArrayBuffer. */
function __ntsc_sign_data(data: unknown, encoding: unknown): string {
  if (typeof data === "string") return __ntsc_buffer_encode_byte_string(data, typeof encoding === "string" ? encoding : undefined);
  if (data instanceof Uint8Array) return __ntsc_buffer_byte_string(data);
  throw __ntsc_errors_invalid_arg_type("data", "of type string or an instance of Buffer, TypedArray, or DataView", data);
}

/** The PEM of a key argument: itself, or `{ key, padding }` with PKCS#1 v1.5 padding. */
function __ntsc_sign_key_material(key: unknown): string {
  if (typeof key === "object" && key !== null && !(key instanceof Uint8Array)) {
    const padding = __ntsc_json_plain_get_property_api<unknown>(key, "padding");
    if (padding !== undefined && padding !== __NTSC_SIGN_PKCS1_PADDING) {
      throw __ntsc_cipher_error("ERR_OSSL_RSA_ILLEGAL_OR_UNSUPPORTED_PADDING_MODE", "error:1C8000A5:Provider routines::illegal or unsupported padding mode");
    }
    return __ntsc_sign_key_material(__ntsc_json_plain_get_property_api<unknown>(key, "key"));
  }
  if (typeof key === "string") return key;
  if (key instanceof Uint8Array) return __ntsc_buffer_byte_string(key);
  throw __ntsc_errors_invalid_arg_type("key", "of type string or an instance of ArrayBuffer, Buffer, TypedArray, DataView, KeyObject, or CryptoKey", key);
}

/** The RSA key of a PRIVATE KEY (PKCS#8) or RSA PRIVATE KEY (PKCS#1) block, or null when the text has none. */
function __ntsc_sign_private_key(text: string): RsaPrivateKeyCt | null {
  const pkcs8 = __ntsc_x509_pem_blocks(text, "PRIVATE KEY");
  const pkcs1 = pkcs8.length > 0 ? pkcs8 : __ntsc_x509_pem_blocks(text, "RSA PRIVATE KEY");
  if (pkcs1.length === 0) return null;
  const der = pkcs8.length > 0 ? pkcs8[0]! : __ntsc_crypto_bytes(__ntsc_x509_pkcs1_to_pkcs8(__ntsc_crypto_text(pkcs1[0]!)));
  try { return new RsaPrivateKeyCt(der); }
  finally {
    if (pkcs8.length === 0) wipe(der);
    let index = 0;
    while (index < pkcs1.length) { wipe(pkcs1[index]!); index += 1; }
  }
}

/** What Sign and Verify share: the message so far, usable until it is signed or verified. */
class __ntsc_crypto_SignMessage {
  __ntsc_message: Bytes;
  __ntsc_done: boolean;
  constructor(algorithm: unknown) {
    __ntsc_sign_check_algorithm(algorithm);
    this.__ntsc_message = new Bytes();
    this.__ntsc_done = false;
  }
  update(data: unknown, inputEncoding?: unknown): this {
    const text = __ntsc_sign_data(data, inputEncoding);
    this.__ntsc_open();
    const bytes = __ntsc_crypto_bytes(text);
    try { this.__ntsc_message.append(bytes); }
    finally { bytes.close(); }
    return this;
  }
  __ntsc_open(): void {
    if (this.__ntsc_done) throw __ntsc_cipher_error("ERR_CRYPTO_INVALID_STATE", "Not initialised");
  }
}

/** Node's Sign for RSA-SHA256. */
export class __ntsc_crypto_Sign extends __ntsc_crypto_SignMessage {
  sign(privateKey: unknown, outputEncoding?: unknown): unknown {
    if (privateKey === undefined || privateKey === null) throw __ntsc_cipher_error("ERR_CRYPTO_SIGN_KEY_REQUIRED", "No key provided to sign");
    const material = __ntsc_sign_key_material(privateKey);
    this.__ntsc_open();
    const key = __ntsc_sign_private_key(material);
    if (key === null) throw __ntsc_cipher_error("ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
    this.__ntsc_done = true;
    try {
      const signature = key.signPkcs1v15Sha256(this.__ntsc_message);
      const text = __ntsc_crypto_text(signature);
      signature.close();
      return __ntsc_cipher_output(text, outputEncoding);
    } finally {
      key.close();
      this.__ntsc_message.close();
    }
  }
}

/** Node's Verify for RSA-SHA256: takes a certificate, a PUBLIC KEY or an RSA PUBLIC KEY (not a private key, which Node accepts). */
export class __ntsc_crypto_Verify extends __ntsc_crypto_SignMessage {
  verify(publicKey: unknown, signature: unknown, signatureEncoding?: unknown): boolean {
    const spkiText = __ntsc_cipher_public_spki(__ntsc_sign_key_material(publicKey));
    const signatureText = __ntsc_cipher_input(signature, signatureEncoding, "signature");
    this.__ntsc_open();
    this.__ntsc_done = true;
    const spki = __ntsc_crypto_bytes(spkiText);
    const signed = __ntsc_crypto_bytes(signatureText);
    try {
      return signed.length === rsaModulusLength(spki) && verifyRsaPkcs1v15Sha256(spki, this.__ntsc_message, signed);
    } finally {
      spki.close();
      signed.close();
      this.__ntsc_message.close();
    }
  }
}

export function __ntsc_crypto_createSign(algorithm: unknown, _options?: unknown): __ntsc_crypto_Sign {
  return new __ntsc_crypto_Sign(algorithm);
}

export function __ntsc_crypto_createVerify(algorithm: unknown, _options?: unknown): __ntsc_crypto_Verify {
  return new __ntsc_crypto_Verify(algorithm);
}
