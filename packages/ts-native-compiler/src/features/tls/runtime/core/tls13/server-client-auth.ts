/**
 * Client authentication on the server side of TLS 1.3 (RFC 8446 section 4.4) and of TLS 1.2 (RFC 5246 section 7.4.8): the
 * CertificateRequest the server sends and the client's Certificate / CertificateVerify the server checks. The scheme must
 * match the leaf's key type.
 *
 * Security invariant: `authenticated` is true only when the client presented a certificate, `judge` accepted its
 * chain AND the CertificateVerify signature over the transcript was verified with that certificate's key. Every
 * parse or signature failure throws; nothing here falls back to "accepted".
 */
import "native:string";
import { Bytes } from "../bytes";
import { copyBytes, sha256, wipe } from "../tls/crypto";
import { OFFERED_SIGNATURES, handshakeAlgorithm, signatureAlgorithm, signatureHolds } from "../tls/signature";
import { parseX509Certificate } from "../tls/x509";
import { certificateVerifyInput, isEmptyCertificate, parseServerCertificate, parseServerCertificateVerify } from "./certificate";

const MAX_TRANSCRIPT = 65536;

/**
 * `reject` (rejectUnauthorized): a client with NO certificate fails the handshake (certificate_required), as
 * SSL_VERIFY_FAIL_IF_NO_PEER_CERT does. `judge` returns OpenSSL's verify code for a presented chain (DER, leaf
 * first, borrowed), "" when it verifies; it never fails the handshake by itself.
 */
export type ClientAuthPolicy = { reject: boolean; judge: (chain: Bytes[]) => string };

/** The CertificateRequest message: an empty context and the signature_algorithms this side checks. */
export function certificateRequest(): Bytes {
  const list = OFFERED_SIGNATURES.length * 2;
  const bytes = [13, 0, 0, list + 9, 0, 0, list + 6, 0, 13, 0, list + 2, 0, list];
  const message = new Bytes(bytes.length + list);
  for (let i = 0; i < bytes.length; i++) message.push(bytes[i]!);
  for (let i = 0; i < OFFERED_SIGNATURES.length; i++) { message.push(OFFERED_SIGNATURES[i]! >>> 8); message.push(OFFERED_SIGNATURES[i]! & 255); }
  return message;
}

function appendChecked(transcript: Bytes, message: Bytes): void {
  if (transcript.length + message.length > MAX_TRANSCRIPT) throw new Error("TLS13_SERVER_TRANSCRIPT_LIMIT");
  transcript.append(message);
}

export class ClientAuth {
  /** 0: Certificate expected, 1: CertificateVerify expected, 2: only Finished may follow. */
  stage: number;
  /** The alert to send before failing (0: none). */
  alert: number;
  /** The certificates presented, DER, leaf first (owned); empty when the client had none. */
  chain: Bytes[];
  /** The judge's verify code, "" when the chain verified. */
  verifyError: string;
  /** Chain accepted AND CertificateVerify signature verified (see the file's invariant). */
  authenticated: boolean;
  private policy: ClientAuthPolicy;
  private leafSpki: Bytes | null;
  /** The CertificateVerify must use a scheme of this kind of key. */
  private leafKeyType: string;
  private signatureVerified: boolean;

  constructor(policy: ClientAuthPolicy) {
    this.stage = 0;
    this.alert = 0;
    this.chain = [];
    this.verifyError = "";
    this.authenticated = false;
    this.policy = policy;
    this.leafSpki = null;
    this.leafKeyType = "";
    this.signatureVerified = false;
  }

  /** Records the alert to send; the caller throws the returned error. */
  private failure(alert: number, reason: string): Error {
    this.alert = alert;
    return new Error(reason);
  }

  /** The client's Certificate message (borrowed); `transcript` is extended with it once accepted. */
  onCertificate(message: Bytes, transcript: Bytes): void {
    if (this.stage !== 0 || message.at(0) !== 11) throw new Error("TLS13_SERVER_CLIENT_AUTH_ORDER");
    const chain: Bytes[] = [];
    if (!isEmptyCertificate(message)) {
      const parsed = parseServerCertificate(message);
      try { for (const entry of parsed.entries) chain.push(copyBytes(entry.der, 0, -1)); } finally { parsed.close(); }
    }
    this.present(chain);
    appendChecked(transcript, message);
  }

  /** The certificates the client presents, leaf first (they become this object's). */
  present(chain: Bytes[]): void {
    this.chain = chain;
    if (chain.length === 0) {
      // RFC 8446 section 4.4.2.4: a server that requires a certificate answers certificate_required.
      if (this.policy.reject) throw this.failure(116, "TLS13_SERVER_CLIENT_CERT_REQUIRED");
      this.verifyError = "UNABLE_TO_GET_ISSUER_CERT";
      this.stage = 2;
      return;
    }
    const leaf = parseX509Certificate(chain[0]!);
    try {
      this.leafKeyType = leaf.keyType;
      this.leafSpki = leaf.spkiDer();
    } finally { leaf.close(); }
    // Node (SSL_VERIFY_PEER with a callback that always continues): a chain that does not verify does not abort the
    // handshake; the verdict reaches the caller, which decides (rejectUnauthorized) once the handshake is done.
    this.verifyError = this.policy.judge(chain);
    this.stage = 1;
  }

  /** The signature of a TLS 1.2 CertificateVerify, over every message before it. All is borrowed. */
  prove12(scheme: number, transcript: Bytes, signature: Bytes): void {
    const algorithm = signatureAlgorithm(scheme);
    if (this.stage !== 1 || this.leafSpki === null) throw new Error("TLS13_SERVER_CLIENT_AUTH_ORDER");
    if (algorithm === null) throw new Error("TLS12_SIGNATURE_SCHEME");
    if (!signatureHolds(this.leafKeyType, this.leafSpki, algorithm, transcript, signature)) throw new Error("TLS12_SIGNATURE");
    this.signatureVerified = true;
    this.stage = 2;
  }

  /** The client's CertificateVerify message (borrowed): its signature over the transcript up to its Certificate. */
  onVerify(message: Bytes, transcript: Bytes): void {
    if (this.stage !== 1 || message.at(0) !== 15 || this.leafSpki === null) throw new Error("TLS13_SERVER_CLIENT_AUTH_ORDER");
    const proof = parseServerCertificateVerify(message);
    try {
      const algorithm = handshakeAlgorithm(proof.scheme.code, this.leafKeyType);
      if (algorithm === null) throw this.failure(47, "TLS13_SERVER_CLIENT_CERT_VERIFY_SCHEME");
      const digest = sha256(transcript);
      try {
        const signed = certificateVerifyInput(digest, "client");
        try {
          if (!signatureHolds(this.leafKeyType, this.leafSpki, algorithm, signed, proof.signature)) {
            throw this.failure(51, "TLS13_SERVER_CLIENT_CERT_VERIFY_SIGNATURE");
          }
        } finally { wipe(signed); }
      } finally { wipe(digest); }
    } finally { proof.close(); }
    this.signatureVerified = true;
    appendChecked(transcript, message);
    this.stage = 2;
  }

  /** Called once the client's Finished verified: fixes the verdict. */
  complete(): void {
    if (this.stage !== 2) throw new Error("TLS13_SERVER_CLIENT_AUTH_ORDER");
    this.authenticated = this.chain.length > 0 && this.verifyError.byteLength === 0 && this.signatureVerified;
  }

  close(): void {
    if (this.leafSpki !== null) { this.leafSpki.close(); this.leafSpki = null; }
    for (let i = 0; i < this.chain.length; i++) this.chain[i].close();
    this.chain = [];
  }
}
