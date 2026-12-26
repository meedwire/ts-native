/** Parse the first authenticated TLS 1.3 handshake message after ServerHello. */
import { Bytes } from "../bytes";

function read16(input: Bytes, offset: number): number {
  if (offset < 0 || offset + 2 > input.length) throw new Error("TLS13_ENCRYPTED_EXTENSIONS_LENGTH");
  return input.at(offset) * 256 + input.at(offset + 1);
}

/**
 * `plaintext` is borrowed and may contain later handshake messages. Without
 * `required` (Node's tls), a server that selected nothing yields "".
 */
export function negotiatedAlpn(plaintext: Bytes, offeredProtocols: string[], required: boolean = true): string {
  if (plaintext.length < 6 || plaintext.at(0) !== 8) throw new Error("TLS13_ENCRYPTED_EXTENSIONS_TYPE");
  const messageLength = plaintext.at(1) * 65536 + read16(plaintext, 2);
  if (messageLength < 2 || messageLength > 32768 || 4 + messageLength > plaintext.length) {
    throw new Error("TLS13_ENCRYPTED_EXTENSIONS_LENGTH");
  }
  let offset = 4;
  const extensionLength = read16(plaintext, offset);
  offset += 2;
  const end = 4 + messageLength;
  if (offset + extensionLength !== end) throw new Error("TLS13_ENCRYPTED_EXTENSIONS_LENGTH");
  const seen: number[] = [];
  let selected = "";
  while (offset < end) {
    if (offset + 4 > end || seen.length >= 32) throw new Error("TLS13_ENCRYPTED_EXTENSIONS_LENGTH");
    const type = read16(plaintext, offset);
    const length = read16(plaintext, offset + 2);
    offset += 4;
    if (offset + length > end) throw new Error("TLS13_ENCRYPTED_EXTENSIONS_LENGTH");
    for (let i = 0; i < seen.length; i++) if (seen[i] === type) throw new Error("TLS13_DUPLICATE_EXTENSION");
    seen.push(type);
    if (type === 16) {
      if (length < 4 || read16(plaintext, offset) !== length - 2) throw new Error("TLS13_ALPN_LENGTH");
      const nameLength = plaintext.at(offset + 2);
      if (nameLength < 1 || nameLength + 3 !== length) throw new Error("TLS13_ALPN_LENGTH");
      for (let i = offset + 3; i < offset + 3 + nameLength; i++) {
        const code = plaintext.at(i);
        if (code < 33 || code > 126) throw new Error("TLS13_ALPN_ASCII");
      }
      selected = plaintext.ascii(offset + 3, offset + 3 + nameLength);
    }
    offset += length;
  }
  if (selected.byteLength === 0) {
    if (!required || offeredProtocols.length === 0) return "";
    throw new Error("TLS13_ALPN_REQUIRED");
  }
  for (let i = 0; i < offeredProtocols.length; i++) if (selected === offeredProtocols[i]) return selected;
  throw new Error("TLS13_ALPN_UNOFFERED");
}
