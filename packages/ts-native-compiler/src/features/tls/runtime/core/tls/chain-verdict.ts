/**
 * What OpenSSL's X509_verify_cert says of a presented chain, as Node shows it: "" when it verifies, else the code of
 * the LAST failed check (Node's verify callback lets the verification go on, so a later failure replaces an earlier
 * one: an expired self-signed certificate is CERT_HAS_EXPIRED). The order is OpenSSL's: build the path (a trusted
 * issuer before a presented one), what each certificate may do, then signatures and dates from the top down.
 *
 * Stricter than OpenSSL in three places, never looser: name constraints are not evaluated, so a path that has them is
 * refused; an issuer needs basicConstraints (a version 1 certificate only as a trusted root); an algorithm this core
 * cannot verify is a signature that does not hold.
 */
import { Bytes } from "../bytes";
import { basicConstraints, isSelfIssued, issuerMatches, verifySignature } from "../tls13/trust-chain";
import { type ParsedX509Certificate, parseX509Certificate, x509ValidAt } from "./x509";

/** A longer path is refused (OpenSSL's own limit is 100; public paths have at most four certificates). */
const CHAIN_DEPTH_LIMIT = 10;

export type ChainPurpose = "server" | "client";

/** The certificates of a list that this core can read; one it cannot read helps no path. */
function readable(list: Bytes[], start: number): ParsedX509Certificate[] {
  const out: ParsedX509Certificate[] = [];
  for (let i = start; i < list.length; i++) {
    try { out.push(parseX509Certificate(list[i])); } catch (error) { continue; }
  }
  return out;
}

function sameCertificate(a: ParsedX509Certificate, b: ParsedX509Certificate): boolean {
  if (a.der.length !== b.der.length) return false;
  for (let i = 0; i < a.der.length; i++) if (a.der.at(i) !== b.der.at(i)) return false;
  return true;
}

function holds(child: ParsedX509Certificate, issuer: ParsedX509Certificate): boolean {
  try { return verifySignature(child, issuer); } catch (error) { return false; }
}

/**
 * A root: its own issuer. A presented one has to have signed itself (a certificate of the same name under an older key
 * goes on); of a trusted one the name is enough, since old roots signed themselves with SHA-1.
 */
function endsPath(cert: ParsedX509Certificate, trusted: boolean): boolean {
  return isSelfIssued(cert) && (trusted || holds(cert, cert));
}

/** The issuer of `child` in `pool`: one whose key made its signature and is in date, else one that at least signed it, else one with the name. */
function issuerIn(child: ParsedX509Certificate, pool: ParsedX509Certificate[], path: ParsedX509Certificate[], nowMs: number): ParsedX509Certificate | null {
  let named: ParsedX509Certificate | null = null;
  let signed: ParsedX509Certificate | null = null;
  for (let i = 0; i < pool.length; i++) {
    const candidate = pool[i];
    if (!issuerMatches(child, candidate) || path.indexOf(candidate) >= 0) continue;
    if (named === null) named = candidate;
    if (!holds(child, candidate)) continue;
    if (x509ValidAt(candidate, nowMs)) return candidate;
    if (signed === null) signed = candidate;
  }
  return signed !== null ? signed : named;
}

/** The keyUsage, when present, allows signing certificates. */
function signsOthers(cert: ParsedX509Certificate): boolean { return cert.keyUsage === -1 || (cert.keyUsage & 0x0400) !== 0; }

/** Whether a certificate above the leaf may issue: "" or OpenSSL's code. */
function issuerCode(cert: ParsedX509Certificate, trusted: boolean, subordinateCas: number, purpose: ChainPurpose): string {
  let code = "";
  const versionOneRoot = trusted && cert.version === 0 && isSelfIssued(cert);
  if ((!cert.isCa && !versionOneRoot) || !signsOthers(cert) || !(purpose === "server" ? cert.ekuServerAuth : cert.ekuClientAuth)) code = "INVALID_PURPOSE";
  try {
    const pathLength = basicConstraints(cert, false).pathLength;
    if (pathLength >= 0 && subordinateCas > pathLength) code = "PATH_LENGTH_EXCEEDED";
  } catch (error) { code = "PERMITTED_VIOLATION"; }
  return code;
}

/** Whether the leaf may be used by a TLS server (or client): its extendedKeyUsage and keyUsage allow it when present. */
function leafServes(leaf: ParsedX509Certificate, purpose: ChainPurpose): boolean {
  if (purpose === "server") return leaf.ekuServerAuth && (leaf.keyUsage === -1 || (leaf.keyUsage & 0xa800) !== 0);
  return leaf.ekuClientAuth && (leaf.keyUsage === -1 || (leaf.keyUsage & 0x8800) !== 0);
}

function judge(leaf: ParsedX509Certificate, presented: ParsedX509Certificate[], anchors: ParsedX509Certificate[], nowMs: number, purpose: ChainPurpose): string {
  const path = [leaf];
  let trustedFrom = -1;
  let code = "";
  let top = leaf;
  while (!endsPath(top, trustedFrom >= 0)) {
    let issuer = issuerIn(top, anchors, path, nowMs);
    if (issuer !== null && trustedFrom < 0) trustedFrom = path.length;
    // Once in the store the path stays there: what the peer presents cannot vouch for a trusted certificate.
    if (issuer === null && trustedFrom < 0) issuer = issuerIn(top, presented, path, nowMs);
    if (issuer === null) break;
    if (path.length >= CHAIN_DEPTH_LIMIT) return "CERT_CHAIN_TOO_LONG";
    path.push(issuer);
    top = issuer;
  }
  const complete = endsPath(top, trustedFrom >= 0);
  if (complete && trustedFrom < 0) {
    // A self-signed certificate the peer presented is trusted when the store has the same one.
    for (let i = 0; i < anchors.length && trustedFrom < 0; i++) if (sameCertificate(top, anchors[i])) trustedFrom = path.length - 1;
  }
  if (!complete) code = trustedFrom >= 0 ? "UNABLE_TO_GET_ISSUER_CERT" : "UNABLE_TO_GET_ISSUER_CERT_LOCALLY";
  else if (trustedFrom < 0) code = path.length === 1 ? "DEPTH_ZERO_SELF_SIGNED_CERT" : "SELF_SIGNED_CERT_IN_CHAIN";

  if (!leafServes(leaf, purpose)) code = "INVALID_PURPOSE";
  let subordinateCas = 0;
  for (let i = 1; i < path.length; i++) {
    const failed = issuerCode(path[i], trustedFrom >= 0 && i >= trustedFrom, subordinateCas, purpose);
    if (failed !== "") code = failed;
    if (!isSelfIssued(path[i])) subordinateCas++;
  }

  if (!complete && path.length === 1) code = "UNABLE_TO_VERIFY_LEAF_SIGNATURE";
  for (let i = path.length - 1; i >= 0; i--) {
    const cert = path[i];
    // A self-signed certificate proves nothing by its own signature: it is in the store or it is not trusted.
    if (i + 1 < path.length) {
      if (!signsOthers(path[i + 1])) code = "KEYUSAGE_NO_CERTSIGN";
      if (!holds(cert, path[i + 1])) code = "CERT_SIGNATURE_FAILURE";
    }
    if (nowMs < cert.notBeforeMs) code = "CERT_NOT_YET_VALID";
    else if (!x509ValidAt(cert, nowMs)) code = "CERT_HAS_EXPIRED";
  }
  return code;
}

/**
 * The verdict on `chain` (DER, leaf first, as presented) for `purpose` at `nowMs`, trusting `anchors` (DER). All
 * inputs are borrowed. A leaf this core cannot read throws: there is nothing to say about it.
 */
export function chainVerdict(chain: Bytes[], anchors: Bytes[], nowMs: number, purpose: ChainPurpose): string {
  if (chain.length === 0) return "UNABLE_TO_GET_ISSUER_CERT_LOCALLY";
  const leaf = parseX509Certificate(chain[0]);
  const presented = readable(chain, 1);
  const trusted = readable(anchors, 0);
  try { return judge(leaf, presented, trusted, nowMs, purpose); }
  finally {
    leaf.close();
    for (let i = 0; i < presented.length; i++) presented[i].close();
    for (let i = 0; i < trusted.length; i++) trusted[i].close();
  }
}
