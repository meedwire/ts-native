/** Both ends of the TLS core in one process, with whatever stands between them: a test changes the bytes on the way. */
import "./native-modules";
import type { Issued } from "./authority";
const { Bytes } = await import("../runtime/core/bytes");
const { CertificateSigner } = await import("../runtime/core/tls/signer");
const { EcP256PrivateKey, isEcPkcs8, parseEcPrivateKeyDer } = await import("../runtime/core/tls/p256");
const { RsaPrivateKeyCt } = await import("../runtime/core/tls/rsa-sign-ct");
const { ClientHandshake } = await import("../runtime/core/tls13/client-handshake");
const { ServerHandshake } = await import("../runtime/core/tls13/server-engine");

export type OwnedBytes = InstanceType<typeof Bytes>;
export type Client = InstanceType<typeof ClientHandshake>;
export type Server = InstanceType<typeof ServerHandshake>;

export function owned(source: Uint8Array): OwnedBytes {
  const out = new Bytes(Math.max(source.length, 1));
  for (const byte of source) out.push(byte);
  return out;
}
/** The bytes of a list the core gave away, released. */
export function take(list: OwnedBytes[]): Uint8Array {
  const out: number[] = [];
  for (const one of list) { for (let i = 0; i < one.length; i++) out.push(one.at(i)); one.close(); }
  return Uint8Array.from(out);
}
export function signerOf(of: Issued): InstanceType<typeof CertificateSigner> {
  const der = owned(Uint8Array.from(Buffer.from(of.key.replace(/-----[^-]+-----|\s/g, ""), "base64")));
  try {
    if (!isEcPkcs8(der)) return CertificateSigner.ofRsa(new RsaPrivateKeyCt(der));
    const scalar = parseEcPrivateKeyDer(der);
    try { return CertificateSigner.ofEc(new EcP256PrivateKey(scalar)); } finally { scalar.close(); }
  } finally { der.close(); }
}
export function send(to: Client | Server, bytes: Uint8Array): boolean {
  const data = owned(bytes);
  try { return to.feed(data); } finally { data.close(); }
}
/** Each record of a run of whole ones. */
export function records(bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let at = 0; at < bytes.length;) {
    const end = at + 5 + bytes[at + 3]! * 256 + bytes[at + 4]!;
    out.push(bytes.slice(at, end));
    at = end;
  }
  return out;
}
export function joined(parts: Uint8Array[]): Uint8Array { return Uint8Array.from(parts.flatMap((part) => [...part])); }

export { Bytes, ClientHandshake, ServerHandshake };
