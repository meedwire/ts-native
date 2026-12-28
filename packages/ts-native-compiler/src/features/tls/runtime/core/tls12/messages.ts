/** The handshake messages of TLS 1.2, for the ECDHE suites with AES-128-GCM. */
import "native:string";
import { Bytes, bytesFromText } from "../bytes";
import { copyBytes } from "../tls/crypto";
import { GROUPS, shareLength } from "../tls/ecdhe";
import { OFFERED_SIGNATURES } from "../tls/signature";
import { TLS13_PLAINTEXT_LIMIT } from "../tls13/records";

export const ECDHE_ECDSA_AES128_GCM = 0xc02b;
export const ECDHE_RSA_AES128_GCM = 0xc02f;
/** The certificates of one chain. */
const CHAIN_LIMIT = 10;

/** Reads a message in order; whatever runs past its end throws TLS12_DECODE. */
export class MessageReader {
  private bytes: Bytes;
  at: number;
  end: number;
  /** The body of a whole message (borrowed). */
  constructor(message: Bytes, kind: number) {
    if (message.length < 4 || message.at(0) !== kind) throw new Error("TLS12_MESSAGE_ORDER");
    this.bytes = message;
    this.at = 4;
    this.end = message.length;
  }
  private need(count: number): void { if (count < 0 || this.at + count > this.end) throw new Error("TLS12_DECODE"); }
  u8(): number { this.need(1); return this.bytes.at(this.at++); }
  u16(): number { return this.u8() * 256 + this.u8(); }
  u24(): number { return this.u16() * 256 + this.u8(); }
  skip(count: number): void { this.need(count); this.at += count; }
  /** Owned. */
  take(count: number): Bytes { this.need(count); this.at += count; return copyBytes(this.bytes, this.at - count, count); }
  text(count: number): string { this.need(count); this.at += count; return this.bytes.ascii(this.at - count, this.at); }
  /** A list of 16-bit values, `length` bytes long. */
  codes(length: number): number[] {
    if (length % 2 !== 0) throw new Error("TLS12_DECODE");
    this.need(length);
    const out: number[] = [];
    for (let i = 0; i < length; i += 2) out.push(this.u16());
    return out;
  }
  finish(): void { if (this.at !== this.end) throw new Error("TLS12_DECODE"); }
}

function push16(out: Bytes, value: number): void { out.push((value >>> 8) & 255); out.push(value & 255); }
function push24(out: Bytes, value: number): void { out.push((value >>> 16) & 255); push16(out, value); }

/** The message with `body` (released). */
function message(kind: number, body: Bytes): Bytes {
  try {
    const out = new Bytes(body.length + 4);
    out.push(kind); push24(out, body.length); out.append(body);
    return out;
  } finally { body.close(); }
}

/** A handshake message in the records it takes, not protected (the message is borrowed). */
export function plaintextRecords(content: Bytes, out: Bytes[]): void {
  for (let at = 0; at < content.length; at += TLS13_PLAINTEXT_LIMIT) {
    const length = Math.min(TLS13_PLAINTEXT_LIMIT, content.length - at);
    const wire = new Bytes(length + 5);
    wire.push(22); wire.push(3); wire.push(3); push16(wire, length);
    wire.append(content, at, length);
    out.push(wire);
  }
}
export function changeCipherSpec(): Bytes {
  const wire = new Bytes(6);
  for (const byte of [20, 3, 3, 0, 1, 1]) wire.push(byte);
  return wire;
}
/** A fatal alert, not protected. */
export function plaintextAlert(description: number): Bytes {
  const wire = new Bytes(7);
  for (const byte of [21, 3, 3, 0, 2, 2, description]) wire.push(byte);
  return wire;
}

/** What a ServerHello chose. */
export type ServerChoice = { random: Bytes; suite: number; extendedMaster: boolean; secureRenegotiation: boolean; protocol: string };

/** The version a ServerHello (borrowed) is of: supported_versions', else the old field's. */
export function serverHelloVersion(hello: Bytes): number {
  const reader = new MessageReader(hello, 2);
  const legacy = reader.u16();
  reader.skip(32);
  reader.skip(reader.u8());
  reader.skip(3);
  if (reader.at === reader.end) return legacy;
  if (reader.u16() !== reader.end - reader.at) throw new Error("TLS12_DECODE");
  while (reader.at < reader.end) {
    const kind = reader.u16();
    const length = reader.u16();
    if (kind === 43 && length === 2) return reader.u16();
    reader.skip(length);
  }
  return legacy;
}

/** A TLS 1.2 ServerHello to a client that resumes nothing: only what was offered may come back. */
export function parseServerHello12(hello: Bytes, sessionId: Bytes, protocols: string[]): ServerChoice {
  const reader = new MessageReader(hello, 2);
  if (reader.u16() !== 0x0303) throw new Error("TLS12_VERSION");
  const random = reader.take(32);
  try {
    const session = reader.take(reader.u8());
    let echoed = session.length > 0 && session.length === sessionId.length;
    for (let i = 0; echoed && i < session.length; i++) echoed = session.at(i) === sessionId.at(i);
    session.close();
    // The id sent names no session: a server that resumes it is not keeping to the protocol (RFC 8446 section 4.1.3).
    if (echoed) throw new Error("TLS12_SESSION_ID");
    const suite = reader.u16();
    if (suite !== ECDHE_ECDSA_AES128_GCM && suite !== ECDHE_RSA_AES128_GCM) throw new Error("TLS12_CIPHER_SUITE");
    if (reader.u8() !== 0) throw new Error("TLS12_COMPRESSION");
    const choice: ServerChoice = { random, suite, extendedMaster: false, secureRenegotiation: false, protocol: "" };
    if (reader.at === reader.end) return choice;
    if (reader.u16() !== reader.end - reader.at) throw new Error("TLS12_DECODE");
    const seen: number[] = [];
    while (reader.at < reader.end) {
      const kind = reader.u16();
      const length = reader.u16();
      if (seen.indexOf(kind) >= 0) throw new Error("TLS12_EXTENSION_REPEATED");
      seen.push(kind);
      if (kind === 0xff01) {
        // The first handshake of a connection renegotiates nothing (RFC 5746 section 3.4).
        if (length !== 1 || reader.u8() !== 0) throw new Error("TLS12_RENEGOTIATION");
        choice.secureRenegotiation = true;
      } else if (kind === 23) {
        if (length !== 0) throw new Error("TLS12_DECODE");
        choice.extendedMaster = true;
      } else if (kind === 16) {
        if (reader.u16() !== length - 2) throw new Error("TLS12_DECODE");
        const size = reader.u8();
        if (size !== length - 3) throw new Error("TLS12_DECODE");
        choice.protocol = reader.text(size);
        if (protocols.indexOf(choice.protocol) < 0) throw new Error("TLS12_ALPN");
      } else if (kind === 0 || kind === 11) reader.skip(length);
      else throw new Error("TLS12_EXTENSION_UNOFFERED");
    }
    return choice;
  } catch (error) { random.close(); throw error; }
}

/** `random` and `protocol` ("" without ALPN) of the choice are borrowed. No session id: nothing is resumed. */
export function serverHello12(choice: ServerChoice): Bytes {
  const extensions = new Bytes(64);
  const body = new Bytes(128);
  try {
    if (choice.secureRenegotiation) { push16(extensions, 0xff01); push16(extensions, 1); extensions.push(0); }
    if (choice.extendedMaster) { push16(extensions, 23); push16(extensions, 0); }
    push16(extensions, 11); push16(extensions, 2); extensions.push(1); extensions.push(0);
    if (choice.protocol !== "") {
      const name = bytesFromText(choice.protocol);
      push16(extensions, 16); push16(extensions, name.length + 3); push16(extensions, name.length + 1); extensions.push(name.length);
      extensions.append(name);
      name.close();
    }
    push16(body, 0x0303);
    body.append(choice.random);
    body.push(0);
    push16(body, choice.suite); body.push(0);
    push16(body, extensions.length); body.append(extensions);
  } finally { extensions.close(); }
  return message(2, body);
}

/** Without certificates when the chain is empty. */
export function certificate12(chain: Bytes[]): Bytes {
  let length = 0;
  for (const der of chain) length += der.length + 3;
  const body = new Bytes(length + 3);
  push24(body, length);
  for (const der of chain) { push24(body, der.length); body.append(der); }
  return message(11, body);
}
/** The certificates (owned), leaf first; none when the peer had none. */
export function parseCertificate12(certificate: Bytes): Bytes[] {
  const reader = new MessageReader(certificate, 11);
  if (reader.u24() !== reader.end - reader.at) throw new Error("TLS12_DECODE");
  const out: Bytes[] = [];
  try {
    while (reader.at < reader.end) {
      if (out.length >= CHAIN_LIMIT) throw new Error("TLS12_CERTIFICATE_CHAIN_LIMIT");
      const length = reader.u24();
      if (length === 0) throw new Error("TLS12_DECODE");
      out.push(reader.take(length));
    }
    return out;
  } catch (error) { for (const der of out) der.close(); throw error; }
}

/** The server's half of the key exchange: what it signs, after both randoms. */
export function exchangeParameters(group: number, share: Bytes): Bytes {
  const out = new Bytes(share.length + 4);
  out.push(3); push16(out, group); out.push(share.length); out.append(share);
  return out;
}
export function serverKeyExchange(parameters: Bytes, scheme: number, signature: Bytes): Bytes {
  const body = copyBytes(parameters);
  push16(body, scheme); push16(body, signature.length); body.append(signature);
  return message(12, body);
}
/** Every part is owned. */
export type ServerExchange = { group: number; share: Bytes; parameters: Bytes; scheme: number; signature: Bytes };
export function parseServerKeyExchange(exchange: Bytes): ServerExchange {
  const reader = new MessageReader(exchange, 12);
  if (reader.u8() !== 3) throw new Error("TLS12_CURVE");
  const group = reader.u16();
  if (GROUPS.indexOf(group) < 0) throw new Error("TLS12_CURVE");
  if (reader.u8() !== shareLength(group)) throw new Error("TLS12_DECODE");
  const share = reader.take(shareLength(group));
  let signature: Bytes | null = null;
  try {
    const parameters = reader.at;
    const scheme = reader.u16();
    signature = reader.take(reader.u16());
    reader.finish();
    return { group, share, parameters: copyBytes(exchange, 4, parameters - 4), scheme, signature };
  } catch (error) { share.close(); if (signature !== null) signature.close(); throw error; }
}

/** The kinds of client certificate asked for: rsa_sign and ecdsa_sign. */
const CERTIFICATE_TYPES = [1, 64];
export function certificateRequest12(): Bytes {
  const body = new Bytes(64);
  body.push(CERTIFICATE_TYPES.length);
  for (const kind of CERTIFICATE_TYPES) body.push(kind);
  push16(body, OFFERED_SIGNATURES.length * 2);
  for (const scheme of OFFERED_SIGNATURES) push16(body, scheme);
  // No authority named: any may be tried.
  push16(body, 0);
  return message(13, body);
}
/** The signature algorithms a server takes from a client. */
export function parseCertificateRequest12(request: Bytes): number[] {
  const reader = new MessageReader(request, 13);
  reader.skip(reader.u8());
  const signatures = reader.codes(reader.u16());
  reader.skip(reader.u16());
  reader.finish();
  return signatures;
}

export function emptyMessage(kind: number): Bytes { return message(kind, new Bytes(1)); }

export function clientKeyExchange(share: Bytes): Bytes {
  const body = new Bytes(share.length + 1);
  body.push(share.length); body.append(share);
  return message(16, body);
}
/** The client's public value (owned). */
export function parseClientKeyExchange(exchange: Bytes): Bytes {
  const reader = new MessageReader(exchange, 16);
  const share = reader.take(reader.u8());
  try { reader.finish(); return share; } catch (error) { share.close(); throw error; }
}

export function certificateVerify12(scheme: number, signature: Bytes): Bytes {
  const body = new Bytes(signature.length + 4);
  push16(body, scheme); push16(body, signature.length); body.append(signature);
  return message(15, body);
}
/** The signature is owned. */
export function parseCertificateVerify12(verify: Bytes): { scheme: number; signature: Bytes } {
  const reader = new MessageReader(verify, 15);
  const scheme = reader.u16();
  const signature = reader.take(reader.u16());
  try { reader.finish(); return { scheme, signature }; } catch (error) { signature.close(); throw error; }
}
