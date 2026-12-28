/** The ephemeral key of one key exchange, in the groups offered: X25519 and P-256. */
import { Bytes } from "../bytes";
import { randomBytes } from "../random";
import { x25519, x25519Base } from "../tls13/x25519";
import { wipe } from "./crypto";
import { EcP256PrivateKey } from "./p256";

export const GROUP_X25519 = 29;
export const GROUP_P256 = 23;
/** In the order preferred. */
export const GROUPS = [GROUP_X25519, GROUP_P256];

/** The length of a group's public value, 0 for a group not offered. */
export function shareLength(group: number): number {
  return group === GROUP_X25519 ? 32 : group === GROUP_P256 ? 65 : 0;
}

export class EphemeralKey {
  readonly group: number;
  /** The public value (owned). */
  readonly share: Bytes;
  private scalar: Bytes | null;
  private point: EcP256PrivateKey | null;

  constructor(group: number) {
    if (shareLength(group) === 0) throw new Error("TLS_GROUP_UNSUPPORTED");
    this.group = group;
    this.scalar = null;
    this.point = null;
    if (group === GROUP_X25519) {
      const scalar = randomBytes(32);
      try { this.share = x25519Base(scalar); } catch (error) { wipe(scalar); throw error; }
      this.scalar = scalar;
    } else {
      const key = EcP256PrivateKey.random();
      try { this.share = key.publicPoint(); } catch (error) { key.close(); throw error; }
      this.point = key;
    }
  }

  /** The secret shared with the peer's public value (borrowed), checked: a point off the curve or of low order throws. */
  agree(peer: Bytes): Bytes {
    if (peer.length !== shareLength(this.group)) throw new Error("TLS_KEY_SHARE_LENGTH");
    if (this.scalar !== null) return x25519(this.scalar, peer);
    if (this.point !== null) return this.point.agree(peer);
    throw new Error("TLS_EPHEMERAL_CLOSED");
  }

  close(): void {
    this.share.close();
    if (this.scalar !== null) { wipe(this.scalar); this.scalar = null; }
    if (this.point !== null) { this.point.close(); this.point = null; }
  }
}
