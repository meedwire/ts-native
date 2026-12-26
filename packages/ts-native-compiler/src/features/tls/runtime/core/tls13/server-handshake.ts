/** Bounded TLS 1.3 server handshake messages for the X25519/RSA-PSS profile. */
import "native:string";
import { Bytes, bytesFromText } from "../bytes";
import { copyBytes, wipe } from "../tls/crypto";

export type ParsedClientHello = {
  random: Bytes;
  sessionId: Bytes;
  keyShare: Bytes;
  serverName: string;
  protocol: string;
  /** Every protocol the client offered, in its order (what a server `ALPNCallback` chooses from). */
  offered: string[];
  /** False when the ClientHello carried no ALPN: HTTP/1.1, and no ALPN in EncryptedExtensions (RFC 7301). */
  alpnOffered: boolean;
  /** The signature_algorithms the client listed (SignatureScheme codes): the certificate's scheme must be among them. */
  signatures: number[];
};

function read16(input: Bytes, offset: number, end: number): number {
  if (offset < 0 || offset + 2 > end) throw new Error("TLS13_CLIENT_HELLO_LENGTH");
  return input.at(offset) * 256 + input.at(offset + 1);
}
function read24(input: Bytes, offset: number, end: number): number {
  if (offset < 0 || offset + 3 > end) throw new Error("TLS13_CLIENT_HELLO_LENGTH");
  return input.at(offset) * 65536 + input.at(offset + 1) * 256 + input.at(offset + 2);
}
function push16(output: Bytes, value: number): void {
  output.push((value >>> 8) & 255); output.push(value & 255);
}
function push24(output: Bytes, value: number): void {
  output.push((value >>> 16) & 255); push16(output, value);
}
function extension(output: Bytes, kind: number, content: Bytes): void {
  if (content.length > 65535) throw new Error("TLS13_SERVER_EXTENSION_LENGTH");
  push16(output, kind); push16(output, content.length); output.append(content);
}
function handshake(kind: number, body: Bytes): Bytes {
  if (body.length > 65531) throw new Error("TLS13_SERVER_MESSAGE_LIMIT");
  const message = new Bytes(body.length + 4);
  message.push(kind); push24(message, body.length); message.append(body);
  return message;
}

/** Returns owned key material copied from a complete borrowed handshake message. */
export function parseClientHello(message: Bytes, supportedProtocols: string[], chosenByCallback: boolean = false): ParsedClientHello {
  if (message.length < 4 + 2 + 32 + 1 + 2 + 2 + 1 + 1 + 2 ||
    message.length > 65536 || message.at(0) !== 1 ||
    read24(message, 1, message.length) !== message.length - 4 ||
    read16(message, 4, message.length) !== 0x0303) throw new Error("TLS13_CLIENT_HELLO_LENGTH");
  const random = copyBytes(message, 6, 32);
  let sessionId: Bytes | null = null;
  let keyShare: Bytes | null = null;
  let serverName = "";
  let protocol = "";
  const offered: string[] = [];
  const signatures: number[] = [];
  // Index in supportedProtocols of the chosen protocol: OpenSSL (SSL_select_next_proto) honours the SERVER's order.
  let protocolRank = supportedProtocols.length;
  try {
    let offset = 38;
    const sessionLength = message.at(offset++);
    if (sessionLength > 32 || offset + sessionLength + 2 > message.length) throw new Error("TLS13_CLIENT_HELLO_SESSION");
    sessionId = copyBytes(message, offset, sessionLength); offset += sessionLength;
    const cipherLength = read16(message, offset, message.length); offset += 2;
    if (cipherLength < 2 || cipherLength % 2 !== 0 || offset + cipherLength + 1 > message.length) {
      throw new Error("TLS13_CLIENT_HELLO_CIPHERS");
    }
    let cipherSupported = false;
    for (let i = offset; i < offset + cipherLength; i += 2) {
      if (read16(message, i, message.length) === 0x1301) cipherSupported = true;
    }
    if (!cipherSupported) throw new Error("TLS13_CLIENT_HELLO_CIPHERS");
    offset += cipherLength;
    const compressionLength = message.at(offset++);
    if (compressionLength !== 1 || offset + compressionLength + 2 > message.length || message.at(offset) !== 0) {
      throw new Error("TLS13_CLIENT_HELLO_COMPRESSION");
    }
    offset += compressionLength;
    const extensionLength = read16(message, offset, message.length); offset += 2;
    if (offset + extensionLength !== message.length) throw new Error("TLS13_CLIENT_HELLO_LENGTH");
    let versionSeen = false; let signatureSeen = false; let alpnSeen = false;
    const seen: number[] = [];
    while (offset < message.length) {
      if (seen.length >= 64 || offset + 4 > message.length) throw new Error("TLS13_CLIENT_HELLO_EXTENSION");
      const kind = read16(message, offset, message.length);
      const length = read16(message, offset + 2, message.length);
      offset += 4;
      const end = offset + length;
      if (end > message.length) throw new Error("TLS13_CLIENT_HELLO_EXTENSION");
      for (let i = 0; i < seen.length; i++) if (seen[i] === kind) throw new Error("TLS13_CLIENT_HELLO_DUPLICATE");
      seen.push(kind);
      if (kind === 43) {
        if (length < 3 || message.at(offset) !== length - 1 || (length - 1) % 2 !== 0) {
          throw new Error("TLS13_CLIENT_HELLO_VERSION");
        }
        for (let i = offset + 1; i < end; i += 2) {
          if (read16(message, i, end) === 0x0304) versionSeen = true;
        }
      } else if (kind === 13) {
        if (length < 4 || read16(message, offset, end) !== length - 2 || (length - 2) % 2 !== 0) {
          throw new Error("TLS13_CLIENT_HELLO_SIGNATURE");
        }
        signatureSeen = true;
        for (let i = offset + 2; i < end; i += 2) signatures.push(read16(message, i, end));
      } else if (kind === 51) {
        if (length < 2 || read16(message, offset, end) !== length - 2) throw new Error("TLS13_CLIENT_HELLO_KEY_SHARE");
        let pos = offset + 2;
        while (pos < end) {
          if (pos + 4 > end) throw new Error("TLS13_CLIENT_HELLO_KEY_SHARE");
          const group = read16(message, pos, end);
          const size = read16(message, pos + 2, end);
          pos += 4;
          if (pos + size > end) throw new Error("TLS13_CLIENT_HELLO_KEY_SHARE");
          if (group === 29) {
            if (keyShare !== null || size !== 32) throw new Error("TLS13_CLIENT_HELLO_KEY_SHARE");
            keyShare = copyBytes(message, pos, 32);
          }
          pos += size;
        }
      } else if (kind === 16) {
        if (length < 4 || read16(message, offset, end) !== length - 2) throw new Error("TLS13_CLIENT_HELLO_ALPN");
        let pos = offset + 2;
        while (pos < end) {
          const size = message.at(pos++);
          if (size < 1 || pos + size > end) throw new Error("TLS13_CLIENT_HELLO_ALPN");
          const name = message.ascii(pos, pos + size);
          offered.push(name);
          for (let i = 0; i < protocolRank; i++) {
            if (name === supportedProtocols[i]) { protocol = name; protocolRank = i; break; }
          }
          pos += size;
        }
        alpnSeen = true;
      } else if (kind === 0) {
        if (length < 5 || read16(message, offset, end) !== length - 2 || message.at(offset + 2) !== 0 ||
          read16(message, offset + 3, end) !== length - 5) throw new Error("TLS13_CLIENT_HELLO_SNI");
        serverName = message.ascii(offset + 5, end);
        if (serverName.byteLength < 1 || serverName.byteLength > 253) throw new Error("TLS13_CLIENT_HELLO_SNI");
        for (let i = 0; i < serverName.byteLength; i++) {
          const byte = serverName.byteAt(i);
          if (byte < 33 || byte > 126) throw new Error("TLS13_CLIENT_HELLO_SNI");
        }
      }
      offset = end;
    }
    // A client without ALPN speaks HTTP/1.1; one that offered only unknown
    // protocols gets no connection. A server without protocols (Node's tls
    // without ALPNProtocols) does not negotiate ALPN at all, unless its ALPNCallback
    // chooses (the engine asks it after the certificate, as OpenSSL's alpn_select_cb).
    const negotiates = supportedProtocols.length > 0;
    if (!negotiates && !chosenByCallback) { alpnSeen = false; protocol = ""; }
    else if (!alpnSeen) protocol = "http/1.1";
    if (!versionSeen || !signatureSeen || keyShare === null || (negotiates && protocol.byteLength === 0)) {
      throw new Error("TLS13_CLIENT_HELLO_UNSUPPORTED");
    }
    return { random, sessionId, keyShare, serverName, protocol, offered, alpnOffered: alpnSeen, signatures };
  } catch (error) { wipe(random); if (sessionId !== null) wipe(sessionId); if (keyShare !== null) wipe(keyShare); throw error; }
}

/** Encodes a complete, owned ServerHello message for transcript use. */
export function serverHello(random: Bytes, sessionId: Bytes, keyShare: Bytes): Bytes {
  if (random.length !== 32 || sessionId.length > 32 || keyShare.length !== 32) {
    throw new Error("TLS13_SERVER_HELLO_CONFIG");
  }
  const body = new Bytes(128);
  try {
    const extensions = new Bytes(64);
    try {
      const version = new Bytes(2);
      try { push16(version, 0x0304); extension(extensions, 43, version); }
      finally { version.close(); }
      const share = new Bytes(36);
      try { push16(share, 29); push16(share, 32); share.append(keyShare); extension(extensions, 51, share); }
      finally { share.close(); }
      push16(body, 0x0303);
      body.append(random);
      body.push(sessionId.length); body.append(sessionId);
      push16(body, 0x1301); body.push(0);
      push16(body, extensions.length); body.append(extensions);
      return handshake(2, body);
    } finally { extensions.close(); }
  } finally { body.close(); }
}

export function encryptedExtensions(protocol: string, alpnOffered: boolean = true): Bytes {
  if (!alpnOffered) {
    const empty = new Bytes(2);
    try {
      push16(empty, 0);
      return handshake(8, empty);
    } finally { empty.close(); }
  }
  if (protocol.byteLength < 1 || protocol.byteLength > 255) throw new Error("TLS13_SERVER_ALPN");
  const name = bytesFromText(protocol);
  let alpn: Bytes | null = null;
  let extensions: Bytes | null = null;
  let body: Bytes | null = null;
  try {
    alpn = new Bytes(name.length + 3);
    extensions = new Bytes(name.length + 7);
    body = new Bytes(name.length + 9);
    push16(alpn, name.length + 1); alpn.push(name.length); alpn.append(name);
    extension(extensions, 16, alpn);
    push16(body, extensions.length); body.append(extensions);
    return handshake(8, body);
  } finally {
    name.close();
    if (alpn !== null) alpn.close();
    if (extensions !== null) extensions.close();
    if (body !== null) body.close();
  }
}

/** The Certificate message: the leaf, then the chain it was given with (each entry without extensions). */
export function serverCertificate(der: Bytes, chain: Bytes[] = []): Bytes {
  if (der.length < 32 || der.length > 65520) throw new Error("TLS13_SERVER_CERTIFICATE_LIMIT");
  let entries = der.length + 5;
  for (let i = 0; i < chain.length; i++) entries += chain[i].length + 5;
  // One handshake record holds the whole message.
  if (entries + 4 > 16000) throw new Error("TLS13_SERVER_CERTIFICATE_LIMIT");
  const body = new Bytes(entries + 4);
  try {
    body.push(0); push24(body, entries);
    push24(body, der.length); body.append(der); push16(body, 0);
    for (let i = 0; i < chain.length; i++) {
      push24(body, chain[i].length); body.append(chain[i]); push16(body, 0);
    }
    return handshake(11, body);
  } finally { body.close(); }
}

export function serverCertificateVerify(signature: Bytes, scheme: number = 0x0804): Bytes {
  if (signature.length < 1 || signature.length > 8192) throw new Error("TLS13_SERVER_SIGNATURE_LIMIT");
  const body = new Bytes(signature.length + 4);
  try {
    push16(body, scheme); push16(body, signature.length); body.append(signature);
    return handshake(15, body);
  } finally { body.close(); }
}
