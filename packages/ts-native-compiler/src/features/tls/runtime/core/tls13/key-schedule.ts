/** RFC 5869 and TLS 1.3 SHA-256 key derivation. Inputs remain caller-owned. */
import "native:string";
import { Bytes, bytesFromText } from "../bytes";
import { hmacSha256, sha256, wipe, zeroBytes } from "../tls/crypto";

/**
 * NSS key log (SSLKEYLOGFILE), what OpenSSL hands Node's 'keylog': a secret's
 * label, the ClientHello random in hex and the secret (borrowed).
 */
export type Tls13Keylog = (label: string, clientRandomHex: string, secret: Bytes) => void;

const HEX_DIGITS = "0123456789abcdef";

/** Lowercase hex of `length` bytes from `start`. */
export function keylogHex(bytes: Bytes, start: number = 0, length: number = bytes.length - start): string {
  let out = "";
  for (let i = start; i < start + length; i++) {
    const value = bytes.at(i);
    out += HEX_DIGITS.charAt(Math.floor(value / 16)) + HEX_DIGITS.charAt(value % 16);
  }
  return out;
}

const HASH_LENGTH = 32;
const MAX_EXPAND_LENGTH = 255 * HASH_LENGTH;

export function hkdfExtract(salt: Bytes, inputKeyMaterial: Bytes): Bytes {
  return hmacSha256(salt, inputKeyMaterial);
}

export function hkdfExpand(pseudorandomKey: Bytes, info: Bytes, length: number): Bytes {
  if (pseudorandomKey.length !== HASH_LENGTH || info.length > 4096 ||
    length < 0 || length > MAX_EXPAND_LENGTH || length % 1 !== 0) {
    throw new Error("TLS13_HKDF_LENGTH");
  }
  const output = new Bytes(length === 0 ? 1 : length, "erase");
  let previous: Bytes | null = null;
  try {
    previous = zeroBytes(0, "erase");
    for (let counter = 1; output.length < length; counter++) {
      const input = new Bytes(previous.length + info.length + 1, "erase");
      try {
        input.append(previous);
        input.append(info);
        input.push(counter);
        const block = hmacSha256(pseudorandomKey, input);
        const stale = previous;
        previous = block;
        wipe(stale);
        const remaining = length - output.length;
        output.append(block, 0, remaining < HASH_LENGTH ? remaining : HASH_LENGTH);
      } finally { wipe(input); }
    }
    return output;
  } catch (error) { wipe(output); throw error; }
  finally { if (previous !== null) wipe(previous); }
}

/** `label` excludes the mandatory ASCII "tls13 " prefix. */
export function hkdfExpandLabel(secret: Bytes, label: string, context: Bytes, length: number): Bytes {
  if (label.byteLength < 1 || label.byteLength > 249 || context.length > 255 ||
    length < 0 || length > MAX_EXPAND_LENGTH || length % 1 !== 0) {
    throw new Error("TLS13_LABEL_LENGTH");
  }
  for (let i = 0; i < label.byteLength; i++) {
    const code = label.byteAt(i);
    if (code < 32 || code > 126) throw new Error("TLS13_LABEL_ASCII");
  }
  const encodedLabel = bytesFromText("tls13 " + label);
  try {
    const info = new Bytes(2 + 1 + encodedLabel.length + 1 + context.length, "erase");
    try {
      info.push((length >>> 8) & 255);
      info.push(length & 255);
      info.push(encodedLabel.length);
      info.append(encodedLabel);
      info.push(context.length);
      info.append(context);
      return hkdfExpand(secret, info, length);
    } finally { info.close(); }
  } finally { encodedLabel.close(); }
}

/** `messages` contains complete handshake messages, without TLS record headers. */
export function deriveSecret(secret: Bytes, label: string, messages: Bytes): Bytes {
  const transcriptHash = sha256(messages);
  try { return hkdfExpandLabel(secret, label, transcriptHash, HASH_LENGTH); }
  finally { wipe(transcriptHash); }
}

export function trafficKey(secret: Bytes): Bytes {
  const empty = zeroBytes(0);
  try { return hkdfExpandLabel(secret, "key", empty, 16); }
  finally { empty.close(); }
}

export function trafficIv(secret: Bytes): Bytes {
  const empty = zeroBytes(0);
  try { return hkdfExpandLabel(secret, "iv", empty, 12); }
  finally { empty.close(); }
}

/**
 * RFC 8446 §7.5's TLS-Exporter: HKDF-Expand-Label(Derive-Secret(exporter_master_secret,
 * label, ""), "exporter", Hash(context), length). No context is the empty one
 * (OpenSSL's SSL_export_keying_material for TLS 1.3).
 */
export function exportKeyingMaterial(exporterSecret: Bytes, label: string, context: Bytes | null, length: number): Bytes {
  const empty = zeroBytes(0);
  try {
    const secret = deriveSecret(exporterSecret, label, empty);
    try {
      const contextHash = sha256(context === null ? empty : context);
      try { return hkdfExpandLabel(secret, "exporter", contextHash, length); }
      finally { wipe(contextHash); }
    } finally { wipe(secret); }
  } finally { empty.close(); }
}
