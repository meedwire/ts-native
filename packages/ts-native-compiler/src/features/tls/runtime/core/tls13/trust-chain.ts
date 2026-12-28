/** Bounded X.509 server-chain validation against explicit DER trust anchors. */
import "native:string";
import { Bytes } from "../bytes";
import { constantTimeEqual, wipe } from "../tls/crypto";
import { signatureHolds, type SignatureAlgorithm } from "../tls/signature";
import { matchesX509Hostname, parseX509Certificate, ParsedX509Certificate, x509ValidAt } from "../tls/x509";

export const TLS13_CHAIN_INTERMEDIATE_LIMIT = 3;
export const TLS13_CHAIN_ANCHOR_LIMIT = 8;
const BASIC_CONSTRAINTS_OID = [85, 29, 19];
const NAME_CONSTRAINTS_OID = [85, 29, 30];
const POLICY_CONSTRAINTS_OID = [85, 29, 36];
const INHIBIT_ANY_POLICY_OID = [85, 29, 54];

/** An RSA-PSS AlgorithmIdentifier with one hash for all, the salt as long as it and the default trailer: no other profile is read. */
function pssIdentifier(hash: string, salt: string): string {
  return "304106092a864886f70d01010a3034" +
    "a00f300d06096086480165030402" + hash + "0500" +
    "a11c301a06092a864886f70d010108300d06096086480165030402" + hash + "0500" +
    "a2030201" + salt;
}
/** The AlgorithmIdentifier DER of every signature a certificate may carry here: SHA-1 and older are never checked, so never hold. */
const CERTIFICATE_ALGORITHMS: { der: string; algorithm: SignatureAlgorithm }[] = [
  { der: "300d06092a864886f70d01010b0500", algorithm: { kind: "pkcs1", hash: "sha256" } },
  { der: "300d06092a864886f70d01010c0500", algorithm: { kind: "pkcs1", hash: "sha384" } },
  { der: "300d06092a864886f70d01010d0500", algorithm: { kind: "pkcs1", hash: "sha512" } },
  { der: "300a06082a8648ce3d040302", algorithm: { kind: "ecdsa", hash: "sha256" } },
  { der: "300a06082a8648ce3d040303", algorithm: { kind: "ecdsa", hash: "sha384" } },
  { der: "300a06082a8648ce3d040304", algorithm: { kind: "ecdsa", hash: "sha512" } },
  { der: pssIdentifier("01", "20"), algorithm: { kind: "pss", hash: "sha256" } },
  { der: pssIdentifier("02", "30"), algorithm: { kind: "pss", hash: "sha384" } },
  { der: pssIdentifier("03", "40"), algorithm: { kind: "pss", hash: "sha512" } },
];

type DerSpan = { tag: number; start: number; content: number; end: number };
type BasicConstraints = { critical: boolean; pathLength: number };

function der(bytes: Bytes, start: number, limit: number, tag: number): DerSpan {
  if (start < 0 || start + 2 > limit || limit > bytes.length || bytes.at(start) !== tag) throw new Error("TLS13_CHAIN_DER");
  const first = bytes.at(start + 1);
  let length = first; let content = start + 2;
  if (first >= 128) {
    const count = first & 127;
    if (count < 1 || count > 3 || content + count > limit || bytes.at(content) === 0) throw new Error("TLS13_CHAIN_DER");
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + bytes.at(content + i);
    if (length < 128) throw new Error("TLS13_CHAIN_DER");
    content = content + count;
  }
  if (length > limit - content) throw new Error("TLS13_CHAIN_DER");
  return { tag, start, content, end: content + length };
}
function oidEquals(bytes: Bytes, value: DerSpan, expected: number[]): boolean {
  if (value.end - value.content !== expected.length) return false;
  for (let i = 0; i < expected.length; i++) if (bytes.at(value.content + i) !== expected[i]) return false;
  return true;
}
function parsePathLength(bytes: Bytes, value: DerSpan): number {
  const size = value.end - value.content;
  if (size < 1 || size > 3 || (bytes.at(value.content) & 128) !== 0 ||
    (size > 1 && bytes.at(value.content) === 0 && (bytes.at(value.content + 1) & 128) === 0)) {
    throw new Error("TLS13_CHAIN_PATH_LENGTH");
  }
  let length = 0;
  for (let i = value.content; i < value.end; i++) length = length * 256 + bytes.at(i);
  return length;
}

/**
 * X.509 parser already checks DER structure; inspect CA path length and unsupported name constraints. Policy constraints
 * are refused too unless `refusePolicies` is false (OpenSSL ignores them when no policy is asked for).
 */
export function basicConstraints(cert: ParsedX509Certificate, refusePolicies: boolean = true): BasicConstraints {
  const bytes = cert.der;
  if (cert.spki.end === cert.tbs.end) return { critical: false, pathLength: -1 };
  const wrapper = der(bytes, cert.spki.end, cert.tbs.end, 163);
  if (wrapper.end !== cert.tbs.end) throw new Error("TLS13_CHAIN_EXTENSIONS");
  const sequence = der(bytes, wrapper.content, wrapper.end, 48);
  if (sequence.end !== wrapper.end) throw new Error("TLS13_CHAIN_EXTENSIONS");
  let position = sequence.content;
  let found = false;
  let critical = false;
  let pathLength = -1;
  while (position < sequence.end) {
    const extension = der(bytes, position, sequence.end, 48); position = extension.end;
    const oid = der(bytes, extension.content, extension.end, 6);
    if (oidEquals(bytes, oid, NAME_CONSTRAINTS_OID) || (refusePolicies &&
      (oidEquals(bytes, oid, POLICY_CONSTRAINTS_OID) || oidEquals(bytes, oid, INHIBIT_ANY_POLICY_OID)))) throw new Error("TLS13_CHAIN_UNSUPPORTED_CONSTRAINT");
    if (!oidEquals(bytes, oid, BASIC_CONSTRAINTS_OID)) continue;
    if (found) throw new Error("TLS13_CHAIN_DUPLICATE_CONSTRAINT");
    found = true;
    let cursor = oid.end;
    if (bytes.at(cursor) === 1) {
      const flag = der(bytes, cursor, extension.end, 1);
      if (flag.end - flag.content !== 1 || bytes.at(flag.content) !== 255) throw new Error("TLS13_CHAIN_DER");
      critical = true;
      cursor = flag.end;
    }
    const payload = der(bytes, cursor, extension.end, 4);
    if (payload.end !== extension.end) throw new Error("TLS13_CHAIN_DER");
    const inner = der(bytes, payload.content, payload.end, 48);
    if (inner.end !== payload.end) throw new Error("TLS13_CHAIN_DER");
    let innerPosition = inner.content;
    if (innerPosition < inner.end && bytes.at(innerPosition) === 1) {
      const ca = der(bytes, innerPosition, inner.end, 1);
      innerPosition = ca.end;
    }
    if (innerPosition < inner.end) {
      const path = der(bytes, innerPosition, inner.end, 2);
      pathLength = parsePathLength(bytes, path);
      innerPosition = path.end;
    }
    if (innerPosition !== inner.end || (pathLength >= 0 && !cert.isCa)) throw new Error("TLS13_CHAIN_PATH_LENGTH");
  }
  return { critical, pathLength };
}

function hexDigit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}
function algorithmEquals(cert: ParsedX509Certificate, expectedHex: string): boolean {
  const algorithm = cert.signatureAlgorithm;
  if ((algorithm.end - algorithm.start) * 2 !== expectedHex.byteLength) return false;
  for (let i = 0; i < algorithm.end - algorithm.start; i++) {
    const high = hexDigit(expectedHex.byteAt(i * 2));
    const low = hexDigit(expectedHex.byteAt(i * 2 + 1));
    if (high < 0 || low < 0 || cert.der.at(algorithm.start + i) !== high * 16 + low) return false;
  }
  return true;
}
export function issuerMatches(child: ParsedX509Certificate, issuer: ParsedX509Certificate): boolean {
  const childName = child.issuerDer();
  try {
    const issuerName = issuer.subjectDer();
    try { return constantTimeEqual(childName, issuerName); }
    finally { wipe(issuerName); }
  } finally { wipe(childName); }
}
function verifyLink(child: ParsedX509Certificate, issuer: ParsedX509Certificate): boolean {
  return issuerMatches(child, issuer) && verifySignature(child, issuer);
}
/** Whether the key of `issuer` made the signature of `child`; the names are the caller's to compare. */
export function verifySignature(child: ParsedX509Certificate, issuer: ParsedX509Certificate): boolean {
  const known = CERTIFICATE_ALGORITHMS.find((one) => algorithmEquals(child, one.der));
  if (known === undefined) return false;
  const spki = issuer.spkiDer();
  try {
    const tbs = child.tbsDer();
    try {
      const signature = child.signatureBytes();
      try { return signatureHolds(issuer.keyType, spki, known.algorithm, tbs, signature); }
      finally { wipe(signature); }
    } finally { wipe(tbs); }
  } finally { wipe(spki); }
}
function requireCa(cert: ParsedX509Certificate, nowMs: number, subordinateCas: number): void {
  if (!x509ValidAt(cert, nowMs) || !cert.isCa || !cert.ekuServerAuth ||
    cert.keyUsage === -1 || (cert.keyUsage & 0x0400) === 0) throw new Error("TLS13_CHAIN_CA_PURPOSE");
  const constraints = basicConstraints(cert);
  if (!constraints.critical || (constraints.pathLength >= 0 && subordinateCas > constraints.pathLength)) {
    throw new Error("TLS13_CHAIN_CA_CONSTRAINT");
  }
}

export function isSelfIssued(cert: ParsedX509Certificate): boolean { return issuerMatches(cert, cert); }

/** Inputs are borrowed; caller retains the parsed leaf for CertificateVerify. */
export function trustServerCertificateChain(
  leaf: ParsedX509Certificate,
  presentedIntermediates: Bytes[],
  trustAnchors: Bytes[],
  hostname: string,
  nowMs: number,
): void {
  if (presentedIntermediates.length > TLS13_CHAIN_INTERMEDIATE_LIMIT || trustAnchors.length < 1 ||
    trustAnchors.length > TLS13_CHAIN_ANCHOR_LIMIT) throw new Error("TLS13_CHAIN_LIMIT");
  if (!x509ValidAt(leaf, nowMs) || !matchesX509Hostname(leaf, hostname) || leaf.isCa ||
    !leaf.ekuServerAuth || leaf.keyUsage === -1 || (leaf.keyUsage & 0x8000) === 0) {
    throw new Error("TLS13_CHAIN_LEAF_PURPOSE");
  }
  basicConstraints(leaf);
  const intermediates: ParsedX509Certificate[] = [];
  try {
    let child = leaf;
    for (let i = 0; i < presentedIntermediates.length; i++) {
      const issuer = parseX509Certificate(presentedIntermediates[i]);
      intermediates.push(issuer);
      requireCa(issuer, nowMs, i);
      if (!verifyLink(child, issuer)) throw new Error("TLS13_CHAIN_SIGNATURE");
      child = issuer;
    }
    for (let i = 0; i < trustAnchors.length; i++) {
      let anchor: ParsedX509Certificate | null = null;
      try {
        anchor = parseX509Certificate(trustAnchors[i]);
        requireCa(anchor, nowMs, intermediates.length);
        if (verifyLink(child, anchor)) return;
      } catch (error) {
        // A malformed or unusable anchor cannot authenticate this chain;
        // another explicitly configured anchor may still do so.
      } finally { if (anchor !== null) anchor.close(); }
    }
    throw new Error("TLS13_CHAIN_UNTRUSTED");
  } finally {
    for (let i = 0; i < intermediates.length; i++) intermediates[i].close();
  }
}
