/**
 * The private key a TLS peer proves its certificate with (server Certificate, or client Certificate on request):
 * RSA (rsa_pss_rsae_sha256, and rsa_pkcs1_sha256 for a TLS 1.2 peer without it) or EC P-256 (ecdsa_secp256r1_sha256).
 * The scheme follows the KEY type and must be one the peer listed in signature_algorithms; otherwise the caller fails
 * the handshake (no silent downgrade).
 */
import { Bytes } from "../bytes";
import { randomBytes } from "../random";
import { wipe } from "./crypto";
import { EcP256PrivateKey } from "./p256";
import { RsaPrivateKeyCt } from "./rsa-sign-ct";

export const SCHEME_RSA_PSS_SHA256 = 0x0804;
export const SCHEME_ECDSA_P256_SHA256 = 0x0403;
export const SCHEME_RSA_PKCS1_SHA256 = 0x0401;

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

  /** The scheme for a TLS 1.2 peer that takes `codes`, 0 when it takes none of this key's. */
  schemeAmong(codes: number[]): number {
    if (listOffers(codes, this.scheme)) return this.scheme;
    return this.rsa !== null && listOffers(codes, SCHEME_RSA_PKCS1_SHA256) ? SCHEME_RSA_PKCS1_SHA256 : 0;
  }

  /** The signature over `message` (borrowed; each scheme hashes it with SHA-256 itself). Owned result. */
  sign(message: Bytes, scheme: number = this.scheme): Bytes {
    if (this.rsa !== null) {
      if (scheme === SCHEME_RSA_PKCS1_SHA256) return this.rsa.signPkcs1v15Sha256(message);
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

/** The certificate chain (DER, leaf first) and the key a client proves itself with; owned by the handshake once returned. */
export type ClientIdentity = { chain: Bytes[]; key: CertificateSigner };
export function closeIdentity(identity: ClientIdentity): void {
  identity.key.close();
  for (const der of identity.chain) der.close();
}

/** The signature_algorithms codes in a ClientHello/CertificateRequest list: does it contain `scheme`? */
export function listOffers(codes: number[], scheme: number): boolean {
  for (let i = 0; i < codes.length; i++) if (codes[i] === scheme) return true;
  return false;
}
