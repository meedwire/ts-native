/** TLS 1.2 AES-128-GCM record protection (RFC 5246 section 6.2.3.3, RFC 5288): the type travels in the clear, the nonce's end in each record. */
import { Bytes } from "../bytes";
import { Aes128, copyBytes, gcmOpen, gcmSeal, wipe } from "../tls/crypto";
import { TLS12, type RecordTraffic } from "../tls/record-traffic";
import { TLS13_PLAINTEXT_LIMIT } from "../tls13/records";

/** The record's own 8 bytes of the nonce, and GCM's tag. */
const OVERHEAD = 24;
/** AES blocks under one key: TLS 1.2 has no KeyUpdate, so the connection ends well before GCM's bound (a terabyte). */
const KEY_BLOCK_LIMIT = 68719476736;

function appendSequence(out: Bytes, sequence: number): void {
  const high = Math.floor(sequence / 4294967296);
  for (let shift = 24; shift >= 0; shift -= 8) out.push((high >>> shift) & 255);
  for (let shift = 24; shift >= 0; shift -= 8) out.push((sequence >>> shift) & 255);
}

export class Tls12Traffic implements RecordTraffic {
  readonly version: number;
  sequence: number;
  private aes: Aes128;
  private salt: Bytes;
  private blocks: number;
  private failed: boolean;

  /** `key` (16 bytes) and `salt` (4 bytes) are borrowed. */
  constructor(key: Bytes, salt: Bytes) {
    if (key.length !== 16 || salt.length !== 4) throw new Error("TLS12_TRAFFIC_KEY");
    this.version = TLS12;
    this.sequence = 0;
    this.blocks = 0;
    this.failed = false;
    this.salt = copyBytes(salt, 0, -1, "erase");
    this.aes = new Aes128(key);
  }

  /** What GCM authenticates besides the text: the sequence number, the type, the version and the plaintext's length. */
  private authenticated(type: number, length: number): Bytes {
    const out = new Bytes(13);
    appendSequence(out, this.sequence);
    out.push(type); out.push(3); out.push(3);
    out.push((length >>> 8) & 255); out.push(length & 255);
    return out;
  }

  private spend(length: number): void {
    this.blocks += Math.floor(length / 16) + 2;
    if (this.failed || this.blocks > KEY_BLOCK_LIMIT) { this.failed = true; throw new Error("TLS12_KEY_EXHAUSTED"); }
  }

  seal(type: number, content: Bytes): Bytes {
    if (type < 20 || type > 23 || content.length > TLS13_PLAINTEXT_LIMIT) throw new Error("TLS12_PLAINTEXT_LIMIT");
    this.spend(content.length);
    const nonce = copyBytes(this.salt, 0, -1, "erase");
    const aad = this.authenticated(type, content.length);
    try {
      appendSequence(nonce, this.sequence);
      const sealed = gcmSeal(this.aes, nonce, aad, content);
      try {
        const wire = new Bytes(5 + OVERHEAD + content.length);
        const length = content.length + OVERHEAD;
        wire.push(type); wire.push(3); wire.push(3);
        wire.push((length >>> 8) & 255); wire.push(length & 255);
        appendSequence(wire, this.sequence);
        wire.append(sealed);
        this.sequence++;
        return wire;
      } finally { wipe(sealed); }
    } finally { wipe(nonce); aad.close(); }
  }

  open(wire: Bytes): { type: number; content: Bytes } {
    const length = wire.length - 5 - OVERHEAD;
    if (length < 0 || length > TLS13_PLAINTEXT_LIMIT || wire.at(1) !== 3 || wire.at(2) !== 3 ||
      wire.at(3) * 256 + wire.at(4) !== wire.length - 5) { this.failed = true; throw new Error("TLS12_RECORD_LENGTH"); }
    this.spend(length);
    const type = wire.at(0);
    const nonce = copyBytes(this.salt, 0, -1, "erase");
    const aad = this.authenticated(type, length);
    const sealed = copyBytes(wire, 13);
    try {
      nonce.append(wire, 5, 8);
      const content = gcmOpen(this.aes, nonce, aad, sealed);
      this.sequence++;
      return { type, content };
    } catch (error) { this.failed = true; throw error; }
    finally { wipe(nonce); aad.close(); sealed.close(); }
  }

  close(): void {
    this.failed = true;
    this.aes.close();
    wipe(this.salt);
  }
}
