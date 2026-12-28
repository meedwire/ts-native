/** Bounded TLS 1.3 Certificate framing. Parsing does not authenticate a peer. */
import "native:string";
import { Bytes, bytesFromText } from "../bytes";
import { copyBytes, wipe } from "../tls/crypto";

export const TLS13_CERTIFICATE_MESSAGE_LIMIT = 65536;
export const TLS13_CERTIFICATE_CHAIN_LIMIT = 4;
export const TLS13_CERTIFICATE_DER_LIMIT = 65536;
export const TLS13_CERTIFICATE_EXTENSIONS_LIMIT = 4096;
export const TLS13_CERTIFICATE_VERIFY_SIGNATURE_LIMIT = 8192;

export type CertificateExtension = { type: number; data: Bytes };
export type CertificateEntry = { der: Bytes; extensions: CertificateExtension[] };
export type SignatureSchemeName = "ecdsa_secp256r1_sha256" | "ecdsa_secp384r1_sha384" | "ecdsa_secp521r1_sha512" |
  "rsa_pss_rsae_sha256" | "rsa_pss_rsae_sha384" | "rsa_pss_rsae_sha512" | "ed25519";
export type SignatureKeyType = "ec-p256" | "ec-p384" | "ec-p521" | "rsa" | "ed25519";
export type SignatureScheme = { code: number; name: SignatureSchemeName; keyType: SignatureKeyType; hash: "sha256" | "sha384" | "sha512" | "intrinsic" };

function read16(input: Bytes, offset: number, end: number): number {
  if (offset < 0 || offset + 2 > end) throw new Error("TLS13_CERTIFICATE_LENGTH");
  return input.at(offset) * 256 + input.at(offset + 1);
}
function read24(input: Bytes, offset: number, end: number): number {
  if (offset < 0 || offset + 3 > end) throw new Error("TLS13_CERTIFICATE_LENGTH");
  return input.at(offset) * 65536 + input.at(offset + 1) * 256 + input.at(offset + 2);
}
function closeEntries(entries: CertificateEntry[]): void {
  for (let i = 0; i < entries.length; i++) {
    wipe(entries[i].der);
    for (let j = 0; j < entries[i].extensions.length; j++) wipe(entries[i].extensions[j].data);
  }
}

/** All DER and extension bytes are owned copies; close them after use. */
export class ParsedServerCertificate {
  entries: CertificateEntry[];
  constructor(entries: CertificateEntry[]) { this.entries = entries; }
  close(): void { closeEntries(this.entries); this.entries = []; }
}

/** `message` is one complete, borrowed TLS handshake message including its header. */
export function parseServerCertificate(message: Bytes): ParsedServerCertificate {
  if (message.data === 0 || message.length < 4 + 1 + 3 ||
    message.length > TLS13_CERTIFICATE_MESSAGE_LIMIT || message.at(0) !== 11 ||
    read24(message, 1, message.length) !== message.length - 4) throw new Error("TLS13_CERTIFICATE_LENGTH");
  let offset = 4;
  const contextLength = message.at(offset++);
  if (contextLength !== 0) throw new Error("TLS13_CERTIFICATE_CONTEXT");
  const listLength = read24(message, offset, message.length); offset += 3;
  if (listLength === 0 || offset + listLength !== message.length) throw new Error("TLS13_CERTIFICATE_LIST");
  const entries: CertificateEntry[] = [];
  try {
    while (offset < message.length) {
      if (entries.length >= TLS13_CERTIFICATE_CHAIN_LIMIT) throw new Error("TLS13_CERTIFICATE_CHAIN_LIMIT");
      const derLength = read24(message, offset, message.length); offset += 3;
      if (derLength < 1 || derLength > TLS13_CERTIFICATE_DER_LIMIT ||
        offset + derLength + 2 > message.length) throw new Error("TLS13_CERTIFICATE_DER_LIMIT");
      const entry: CertificateEntry = { der: copyBytes(message, offset, derLength), extensions: [] };
      entries.push(entry);
      offset += derLength;
      const extensionsLength = read16(message, offset, message.length); offset += 2;
      if (extensionsLength > TLS13_CERTIFICATE_EXTENSIONS_LIMIT ||
        offset + extensionsLength > message.length) throw new Error("TLS13_CERTIFICATE_EXTENSIONS_LIMIT");
      const extensionsEnd = offset + extensionsLength;
      while (offset < extensionsEnd) {
        if (entry.extensions.length >= 16 || offset + 4 > extensionsEnd) throw new Error("TLS13_CERTIFICATE_EXTENSION");
        const type = read16(message, offset, extensionsEnd);
        const length = read16(message, offset + 2, extensionsEnd);
        offset += 4;
        if (offset + length > extensionsEnd) throw new Error("TLS13_CERTIFICATE_EXTENSION");
        for (let i = 0; i < entry.extensions.length; i++) {
          if (entry.extensions[i].type === type) throw new Error("TLS13_CERTIFICATE_DUPLICATE_EXTENSION");
        }
        entry.extensions.push({ type, data: copyBytes(message, offset, length) });
        offset += length;
      }
    }
    return new ParsedServerCertificate(entries);
  } catch (error) { closeEntries(entries); throw error; }
}

/** The Certificate message of a peer with no certificate to present (RFC 8446 section 4.4.2): empty context, empty list. */
export function emptyCertificate(): Bytes {
  const message = new Bytes(8);
  const bytes = [11, 0, 0, 4, 0, 0, 0, 0];
  for (let i = 0; i < bytes.length; i++) message.push(bytes[i]!);
  return message;
}

/** True for exactly the message emptyCertificate() builds (borrowed input). */
export function isEmptyCertificate(message: Bytes): boolean {
  if (message.length !== 8) return false;
  const bytes = [11, 0, 0, 4, 0, 0, 0, 0];
  for (let i = 0; i < bytes.length; i++) if (message.at(i) !== bytes[i]) return false;
  return true;
}

/** This profile matches the signature schemes in clientHello; it is metadata,
 * not a claim that a signature or certificate chain has been verified. */
export function certificateVerifyScheme(code: number): SignatureScheme | null {
  if (code === 0x0403) return { code, name: "ecdsa_secp256r1_sha256", keyType: "ec-p256", hash: "sha256" };
  if (code === 0x0503) return { code, name: "ecdsa_secp384r1_sha384", keyType: "ec-p384", hash: "sha384" };
  if (code === 0x0603) return { code, name: "ecdsa_secp521r1_sha512", keyType: "ec-p521", hash: "sha512" };
  if (code === 0x0804) return { code, name: "rsa_pss_rsae_sha256", keyType: "rsa", hash: "sha256" };
  if (code === 0x0805) return { code, name: "rsa_pss_rsae_sha384", keyType: "rsa", hash: "sha384" };
  if (code === 0x0806) return { code, name: "rsa_pss_rsae_sha512", keyType: "rsa", hash: "sha512" };
  if (code === 0x0807) return { code, name: "ed25519", keyType: "ed25519", hash: "intrinsic" };
  return null;
}

/** The signature bytes are an owned copy; no cryptographic verification occurs. */
export class ParsedCertificateVerify {
  scheme: SignatureScheme;
  signature: Bytes;
  constructor(scheme: SignatureScheme, signature: Bytes) { this.scheme = scheme; this.signature = signature; }
  close(): void { wipe(this.signature); }
}

/** `message` is one complete, borrowed CertificateVerify handshake message. */
export function parseServerCertificateVerify(message: Bytes): ParsedCertificateVerify {
  if (message.data === 0 || message.length < 4 + 2 + 2 + 1 ||
    message.length > TLS13_CERTIFICATE_VERIFY_SIGNATURE_LIMIT + 8 || message.at(0) !== 15 ||
    read24(message, 1, message.length) !== message.length - 4) throw new Error("TLS13_CERTIFICATE_VERIFY_LENGTH");
  const code = read16(message, 4, message.length);
  const scheme = certificateVerifyScheme(code);
  if (scheme === null) throw new Error("TLS13_CERTIFICATE_VERIFY_SCHEME");
  const length = read16(message, 6, message.length);
  if (length < 1 || length > TLS13_CERTIFICATE_VERIFY_SIGNATURE_LIMIT || length + 8 !== message.length) {
    throw new Error("TLS13_CERTIFICATE_VERIFY_LENGTH");
  }
  return new ParsedCertificateVerify(scheme, copyBytes(message, 8, length));
}

/** Signed input from RFC 9846 Section 4.5.2; `transcriptHash` is borrowed. */
export function certificateVerifyInput(transcriptHash: Bytes, role: "server" | "client"): Bytes {
  if (transcriptHash.data === 0 || transcriptHash.length !== 32) throw new Error("TLS13_CERTIFICATE_VERIFY_HASH");
  const context = bytesFromText(role === "server" ?
    "TLS 1.3, server CertificateVerify" : "TLS 1.3, client CertificateVerify");
  try {
    const signed = new Bytes(64 + context.length + 1 + transcriptHash.length);
    try {
      for (let i = 0; i < 64; i++) signed.push(32);
      signed.append(context);
      signed.push(0);
      signed.append(transcriptHash);
      return signed;
    } catch (error) { wipe(signed); throw error; }
  } finally { context.close(); }
}
