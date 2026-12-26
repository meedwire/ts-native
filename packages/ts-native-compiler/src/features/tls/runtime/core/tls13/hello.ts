/** Bounded TLS 1.3 hello messages for AES-128-GCM and X25519. */
import "native:string";
import { Bytes, bytesFromText } from "../bytes";
import { constantTimeEqual, copyBytes, fromHex, wipe } from "../tls/crypto";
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

/** Returned handshake message is owned by the caller and enters the transcript. */
export function clientHello(random: Bytes, sessionId: Bytes, keyShare: Bytes,
  serverName: string, protocols: string[]): Bytes {
  if (random.length !== 32 || sessionId.length > 32 || keyShare.length !== 32 ||
    protocols.length > 4) throw new Error("TLS13_CLIENT_HELLO_CONFIG");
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
    const versions = new Bytes(3);
    try { versions.push(2); push16(versions, 0x0304); appendExtension(extensions, 43, versions); }
    finally { versions.close(); }
    const groups = new Bytes(4);
    try { push16(groups, 2); push16(groups, 29); appendExtension(extensions, 10, groups); }
    finally { groups.close(); }
    const signatures = new Bytes(6);
    try {
      push16(signatures, 4);
      push16(signatures, 0x0403); // ecdsa_secp256r1_sha256
      push16(signatures, 0x0804); // rsa_pss_rsae_sha256
      appendExtension(extensions, 13, signatures);
    } finally { signatures.close(); }
    const share = new Bytes(38);
    try {
      push16(share, 36);
      push16(share, 29);
      push16(share, 32);
      share.append(keyShare);
      appendExtension(extensions, 51, share);
    } finally { share.close(); }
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
    push16(body, 2);
    push16(body, 0x1301); // TLS_AES_128_GCM_SHA256
    body.push(1);
    body.push(0);
    push16(body, extensions.length);
    body.append(extensions);
    return handshake(1, body);
  } finally { extensions.close(); body.close(); }
}

/** Message is borrowed; random and keyShare in the result are owned. */
export function parseServerHello(message: Bytes, offeredSessionId: Bytes): ParsedServerHello {
  if (message.length < 4 + 38 || message.at(0) !== 2 ||
    message.at(1) * 65536 + read16(message, 2) !== message.length - 4 ||
    read16(message, 4) !== 0x0303) throw new Error("TLS13_SERVER_HELLO_LENGTH");
  const random = copyBytes(message, 6, 32);
  const retryRandom = fromHex("cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c");
  let keyShare: Bytes | null = null;
  try {
    if (constantTimeEqual(random, retryRandom)) throw new Error("TLS13_HELLO_RETRY_UNSUPPORTED");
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
        if (versionSeen || length !== 2 || read16(message, offset) !== 0x0304) throw new Error("TLS13_VERSION");
        versionSeen = true;
      } else if (type === 51) {
        if (keyShare !== null || length !== 36 || read16(message, offset) !== 29 ||
          read16(message, offset + 2) !== 32) throw new Error("TLS13_KEY_SHARE");
        keyShare = copyBytes(message, offset + 4, 32);
      } else throw new Error("TLS13_SERVER_EXTENSION");
      offset += length;
    }
    if (!versionSeen || keyShare === null) throw new Error("TLS13_SERVER_HELLO_INCOMPLETE");
    return { random, keyShare };
  } catch (error) { wipe(random); if (keyShare !== null) wipe(keyShare); throw error; }
  finally { retryRandom.close(); }
}
