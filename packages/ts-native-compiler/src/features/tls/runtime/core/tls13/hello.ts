/** The hello messages of a client that offers TLS 1.3, TLS 1.2 or both, with AES-128-GCM over X25519 and P-256. */
import "native:string";
import { Bytes, bytesFromText } from "../bytes";
import { constantTimeEqual, copyBytes, fromHex, wipe } from "../tls/crypto";
import { GROUPS, GROUP_P256, GROUP_X25519, shareLength } from "../tls/ecdhe";
import { TLS12, TLS13, type VersionRange } from "../tls/record-traffic";
import { OFFERED_SIGNATURES } from "../tls/signature";
import { isIpAddressLiteral } from "../tls/x509";

export type ParsedServerHello = { random: Bytes; keyShare: Bytes };

function push16(out: Bytes, value: number): void {
  out.push((value >>> 8) & 255);
  out.push(value & 255);
}

function read16(input: Bytes, offset: number): number {
  if (offset < 0 || offset + 2 > input.length) throw new Error("TLS13_HELLO_LENGTH");
  return input.at(offset) * 256 + input.at(offset + 1);
}

function appendExtension(extensions: Bytes, type: number, value: Bytes): void {
  if (value.length > 65535 || extensions.length + 4 + value.length > 32768) throw new Error("TLS13_HELLO_LENGTH");
  push16(extensions, type);
  push16(extensions, value.length);
  extensions.append(value);
}

function handshake(type: number, body: Bytes): Bytes {
  if (body.length > 32768) throw new Error("TLS13_HELLO_LENGTH");
  const out = new Bytes(body.length + 4);
  out.push(type);
  out.push((body.length >>> 16) & 255);
  push16(out, body.length);
  out.append(body);
  return out;
}

function asciiName(value: string, maxLength: number): Bytes {
  if (value.byteLength < 1 || value.byteLength > maxLength) throw new Error("TLS13_NAME_LENGTH");
  for (let i = 0; i < value.byteLength; i++) {
    const code = value.byteAt(i);
    if (code < 33 || code > 126) throw new Error("TLS13_NAME_ASCII");
  }
  return bytesFromText(value);
}

/** An extension whose content is a list of 16-bit codes, after the list's length in `lengthBytes` bytes. */
function appendCodes(extensions: Bytes, type: number, codes: number[], lengthBytes: number): void {
  const value = new Bytes(lengthBytes + codes.length * 2);
  try {
    if (lengthBytes === 2) push16(value, codes.length * 2);
    else value.push(codes.length * 2);
    for (const code of codes) push16(value, code);
    appendExtension(extensions, type, value);
  } finally { value.close(); }
}

/**
 * Returned handshake message is owned by the caller and enters the transcript. `keyShare` is the public value for the
 * group of its length, used only by TLS 1.3. `cookie` (borrowed) answers a HelloRetryRequest that brought one.
 */
export function clientHello(random: Bytes, sessionId: Bytes, keyShare: Bytes,
  serverName: string, protocols: string[], versions: VersionRange = { min: TLS13, max: TLS13 }, cookie: Bytes | null = null): Bytes {
  const group = keyShare.length === shareLength(GROUP_X25519) ? GROUP_X25519 : GROUP_P256;
  if (random.length !== 32 || sessionId.length > 32 || keyShare.length !== shareLength(group) ||
    protocols.length > 4) throw new Error("TLS13_CLIENT_HELLO_CONFIG");
  const offers13 = versions.max >= TLS13;
  const offers12 = versions.min <= TLS12;
  const extensions = new Bytes(256);
  const body = new Bytes(512);
  try {
    // RFC 6066 host_name identifies DNS names; IP literals are authenticated
    // by iPAddress SAN and have no SNI entry.
    if (serverName.byteLength > 0 && !isIpAddressLiteral(serverName)) {
      const name = asciiName(serverName, 253);
      const sni = new Bytes(name.length + 5);
      try {
        push16(sni, name.length + 3);
        sni.push(0);
        push16(sni, name.length);
        sni.append(name);
        appendExtension(extensions, 0, sni);
      } finally { name.close(); sni.close(); }
    }
    if (offers13) appendCodes(extensions, 43, offers12 ? [TLS13, TLS12] : [TLS13], 1);
    appendCodes(extensions, 10, GROUPS, 2);
    appendCodes(extensions, 13, OFFERED_SIGNATURES, 2);
    if (offers13) {
      const share = new Bytes(6 + keyShare.length);
      try {
        push16(share, keyShare.length + 4);
        push16(share, group);
        push16(share, keyShare.length);
        share.append(keyShare);
        appendExtension(extensions, 51, share);
      } finally { share.close(); }
    }
    if (offers12) {
      // Uncompressed points; a master secret bound to the handshake (RFC 7627); no renegotiation in course (RFC 5746).
      const points = new Bytes(2);
      const nothing = new Bytes(1);
      try {
        points.push(1); points.push(0);
        appendExtension(extensions, 11, points);
        appendExtension(extensions, 23, nothing);
        nothing.push(0);
        appendExtension(extensions, 0xff01, nothing);
      } finally { points.close(); nothing.close(); }
    }
    if (cookie !== null) {
      const value = new Bytes(cookie.length + 2);
      try { push16(value, cookie.length); value.append(cookie); appendExtension(extensions, 44, value); }
      finally { value.close(); }
    }
    // No protocols offered (Node's default): no ALPN extension at all.
    if (protocols.length > 0) {
    const alpnNames = new Bytes(128);
    const alpn = new Bytes(130);
    try {
      for (let i = 0; i < protocols.length; i++) {
        const name = asciiName(protocols[i], 32);
        try {
          for (let j = 0; j < i; j++) if (protocols[j] === protocols[i]) throw new Error("TLS13_ALPN_DUPLICATE");
          alpnNames.push(name.length);
          alpnNames.append(name);
        } finally { name.close(); }
      }
      push16(alpn, alpnNames.length);
      alpn.append(alpnNames);
      appendExtension(extensions, 16, alpn);
    } finally { alpnNames.close(); alpn.close(); }
    }

    push16(body, 0x0303);
    body.append(random);
    body.push(sessionId.length);
    body.append(sessionId);
    // TLS_AES_128_GCM_SHA256; TLS_ECDHE_ECDSA_ and TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256.
    const suites = offers13 ? (offers12 ? [0x1301, 0xc02b, 0xc02f] : [0x1301]) : [0xc02b, 0xc02f];
    push16(body, suites.length * 2);
    for (const suite of suites) push16(body, suite);
    body.push(1);
    body.push(0);
    push16(body, extensions.length);
    body.append(extensions);
    return handshake(1, body);
  } finally { extensions.close(); body.close(); }
}

/** The random of a ServerHello that is a HelloRetryRequest: SHA-256 of that name (RFC 8446 section 4.1.3). */
const RETRY_RANDOM = "cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c";

/** Whether the server asks for another ClientHello (the message is borrowed). */
export function isHelloRetry(message: Bytes): boolean {
  if (message.length < 38 || message.at(0) !== 2) return false;
  const random = copyBytes(message, 6, 32);
  const retry = fromHex(RETRY_RANDOM);
  try { return constantTimeEqual(random, retry); } finally { random.close(); retry.close(); }
}

/**
 * The extensions of a TLS 1.3 ServerHello or HelloRetryRequest that keeps to what was offered, each to `take` with where its
 * content starts and its length.
 */
function serverExtensions(message: Bytes, offeredSessionId: Bytes, take: (type: number, offset: number, length: number) => void): void {
  if (message.length < 4 + 38 || message.at(0) !== 2 ||
    message.at(1) * 65536 + read16(message, 2) !== message.length - 4 ||
    read16(message, 4) !== 0x0303) throw new Error("TLS13_SERVER_HELLO_LENGTH");
  let offset = 38;
  const sessionLength = message.at(offset++);
  if (sessionLength !== offeredSessionId.length || sessionLength > 32 ||
    offset + sessionLength + 5 > message.length) throw new Error("TLS13_SESSION_ID");
  for (let i = 0; i < sessionLength; i++) {
    if (message.at(offset + i) !== offeredSessionId.at(i)) throw new Error("TLS13_SESSION_ID");
  }
  offset += sessionLength;
  if (read16(message, offset) !== 0x1301 || message.at(offset + 2) !== 0) throw new Error("TLS13_CIPHER_SUITE");
  offset += 3;
  const extensionsLength = read16(message, offset);
  offset += 2;
  if (offset + extensionsLength !== message.length) throw new Error("TLS13_SERVER_HELLO_LENGTH");
  let versionSeen = false;
  while (offset < message.length) {
    if (offset + 4 > message.length) throw new Error("TLS13_SERVER_HELLO_LENGTH");
    const type = read16(message, offset);
    const length = read16(message, offset + 2);
    offset += 4;
    if (offset + length > message.length) throw new Error("TLS13_SERVER_HELLO_LENGTH");
    if (type === 43) {
      if (versionSeen || length !== 2 || read16(message, offset) !== TLS13) throw new Error("TLS13_VERSION");
      versionSeen = true;
    } else take(type, offset, length);
    offset += length;
  }
  if (!versionSeen) throw new Error("TLS13_SERVER_HELLO_INCOMPLETE");
}

/** Message is borrowed; random and keyShare in the result are owned. `group`: the one the client sent a share for. */
export function parseServerHello(message: Bytes, offeredSessionId: Bytes, group: number = GROUP_X25519): ParsedServerHello {
  if (isHelloRetry(message)) throw new Error("TLS13_HELLO_RETRY_UNSUPPORTED");
  const shares: Bytes[] = [];
  try {
    serverExtensions(message, offeredSessionId, (type, offset, length) => {
      if (type !== 51) throw new Error("TLS13_SERVER_EXTENSION");
      const size = shareLength(group);
      if (shares.length > 0 || length !== size + 4 || read16(message, offset) !== group ||
        read16(message, offset + 2) !== size) throw new Error("TLS13_KEY_SHARE");
      shares.push(copyBytes(message, offset + 4, size));
    });
    if (shares.length === 0) throw new Error("TLS13_SERVER_HELLO_INCOMPLETE");
    return { random: copyBytes(message, 6, 32), keyShare: shares[0]! };
  } catch (error) { for (const share of shares) wipe(share); throw error; }
}

/** What a HelloRetryRequest (borrowed) asks for: a share of `group`, and its cookie back (owned, or null). */
export function parseHelloRetry(message: Bytes, offeredSessionId: Bytes, sent: number): { group: number; cookie: Bytes | null } {
  const cookies: Bytes[] = [];
  let group = 0;
  try {
    serverExtensions(message, offeredSessionId, (type, offset, length) => {
      if (type === 51 && group === 0 && length === 2) group = read16(message, offset);
      else if (type === 44 && cookies.length === 0 && length > 2 && read16(message, offset) === length - 2) {
        cookies.push(copyBytes(message, offset + 2, length - 2));
      } else throw new Error("TLS13_SERVER_EXTENSION");
    });
    // It must change the hello, to a group offered and not yet sent (RFC 8446 section 4.1.4).
    if ((group === 0 && cookies.length === 0) || group === sent || (group !== 0 && GROUPS.indexOf(group) < 0)) throw new Error("TLS13_KEY_SHARE");
    return { group: group === 0 ? sent : group, cookie: cookies.length > 0 ? cookies[0]! : null };
  } catch (error) { for (const cookie of cookies) cookie.close(); throw error; }
}
