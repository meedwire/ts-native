/**
 * The private key a TLS 1.3 peer proves its certificate with (server Certificate, or client Certificate on request):
 * RSA (rsa_pss_rsae_sha256) or EC P-256 (ecdsa_secp256r1_sha256). The scheme follows the KEY type and must be one the
 * peer listed in signature_algorithms; otherwise the caller fails the handshake (no silent downgrade).
 */
import { Bytes } from "../bytes";
import { randomBytes } from "../random";
import { wipe } from "./crypto";
import { EcP256PrivateKey } from "./p256";
import { RsaPrivateKeyCt } from "./rsa-sign-ct";

export const SCHEME_RSA_PSS_SHA256 = 0x0804;
export const SCHEME_ECDSA_P256_SHA256 = 0x0403;

export class CertificateSigner {
  /** The SignatureScheme code this key signs with. */
  readonly scheme: number;
  private rsa: RsaPrivateKeyCt | null;
  private ec: EcP256PrivateKey | null;

  private constructor(scheme: number, rsa: RsaPrivateKeyCt | null, ec: EcP256PrivateKey | null) {
    this.scheme = scheme;
    this.rsa = rsa;
    this.ec = ec;
  }

  static ofRsa(key: RsaPrivateKeyCt): CertificateSigner { return new CertificateSigner(SCHEME_RSA_PSS_SHA256, key, null); }
  static ofEc(key: EcP256PrivateKey): CertificateSigner { return new CertificateSigner(SCHEME_ECDSA_P256_SHA256, null, key); }

  /** The signature over `message` (borrowed; each scheme hashes it with SHA-256 itself). Owned result. */
  sign(message: Bytes): Bytes {
    if (this.rsa !== null) {
      const salt = randomBytes(32);
      try { return this.rsa.signPssSha256(message, salt); } finally { wipe(salt); }
    }
    if (this.ec !== null) return this.ec.sign(message);
    throw new Error("TLS13_SIGNER_CLOSED");
  }

  /**
   * True when this key is NOT the one of the certificate: `modulus` is the certificate's RSA modulus, `spki` its EC
   * SubjectPublicKeyInfo (null when the leaf is of the other kind). A key of the other kind than the certificate mismatches.
   */
  mismatches(modulus: Bytes | null, spki: Bytes | null): boolean {
    if (this.rsa !== null) return modulus !== null ? !this.rsa.matchesModulus(modulus) : spki !== null;
    if (this.ec !== null) return spki !== null ? !this.ec.matchesSpki(spki) : modulus !== null;
    return true;
  }

  close(): void {
    if (this.rsa !== null) { this.rsa.close(); this.rsa = null; }
    if (this.ec !== null) { this.ec.close(); this.ec = null; }
  }
}

/** The signature_algorithms codes in a ClientHello/CertificateRequest list: does it contain `scheme`? */
export function listOffers(codes: number[], scheme: number): boolean {
  for (let i = 0; i < codes.length; i++) if (codes[i] === scheme) return true;
  return false;
}
