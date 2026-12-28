/** TLS 1.3 AES-128-GCM record protection with a bounded single-key epoch. */
import { Bytes } from "../bytes";
import { Aes128, copyBytes, gcmOpen, gcmSeal, setByte, wipe } from "../tls/crypto";
import { TLS13, type RecordTraffic } from "../tls/record-traffic";

export const TLS13_PLAINTEXT_LIMIT = 16384;
export const TLS13_CIPHERTEXT_LIMIT = TLS13_PLAINTEXT_LIMIT + 256;
/** Records per key epoch: the AES-GCM limit of RFC 8446 §5.5 (2^24.5), rounded down. */
export const TLS13_EPOCH_RECORD_LIMIT = 16777216;
/** A writer sends its own KeyUpdate well before the epoch limit, so a long connection never reaches it. */
export const TLS13_KEY_UPDATE_AFTER_RECORDS = TLS13_EPOCH_RECORD_LIMIT / 2;

export type Tls13Plaintext = { type: number; content: Bytes };

export class Tls13Traffic implements RecordTraffic {
  readonly version: number;
  aes: Aes128;
  iv: Bytes;
  sequence: number;
  failed: boolean;
  /** Application traffic secret, kept (erasing) only where KeyUpdate may follow. */
  secret: Bytes | null;

  constructor(key: Bytes, iv: Bytes) {
    if (key.length !== 16 || iv.length !== 12) throw new Error("TLS13_TRAFFIC_KEY");
    this.version = TLS13;
    const aes = new Aes128(key);
    try { this.iv = copyBytes(iv, 0, -1, "erase"); }
    catch (error) { aes.close(); throw error; }
    this.aes = aes;
    this.sequence = 0;
    this.failed = false;
    this.secret = null;
  }

  private nonce(): Bytes {
    if (this.failed || this.sequence >= TLS13_EPOCH_RECORD_LIMIT) {
      this.failed = true;
      throw new Error("TLS13_EPOCH_EXHAUSTED");
    }
    const nonce = copyBytes(this.iv, 0, -1, "erase");
    try {
      // RFC 8446 §5.3: the 64-bit big-endian sequence number, left-padded to
      // the IV length, XORed into the IV. The epoch limit keeps it exact.
      let value = this.sequence;
      for (let index = 11; index >= 4 && value > 0; index--) {
        setByte(nonce, index, nonce.at(index) ^ (value % 256));
        value = Math.floor(value / 256);
      }
      return nonce;
    } catch (error) { wipe(nonce); throw error; }
  }

  seal(type: number, content: Bytes): Bytes {
    if (this.failed) throw new Error("TLS13_TRAFFIC_CLOSED");
    if ((type !== 21 && type !== 22 && type !== 23) || content.length > TLS13_PLAINTEXT_LIMIT) {
      this.failed = true;
      throw new Error("TLS13_PLAINTEXT_LIMIT");
    }
    const inner = new Bytes(content.length + 1, "erase");
    let nonce: Bytes | null = null;
    try {
      inner.append(content);
      inner.push(type);
      const header = new Bytes(5);
      try {
        const encryptedLength = inner.length + 16;
        header.push(23); header.push(3); header.push(3);
        header.push((encryptedLength >>> 8) & 255); header.push(encryptedLength & 255);
        nonce = this.nonce();
        const encrypted = gcmSeal(this.aes, nonce, header, inner);
        try {
          const wire = copyBytes(header);
          try { wire.append(encrypted); this.sequence++; return wire; }
          catch (error) { wipe(wire); throw error; }
        } finally { wipe(encrypted); }
      } finally { header.close(); }
    } catch (error) { this.failed = true; throw error; }
    finally { inner.close(); if (nonce !== null) wipe(nonce); }
  }

  open(wire: Bytes): Tls13Plaintext {
    if (this.failed) throw new Error("TLS13_TRAFFIC_CLOSED");
    if (wire.length < 5 + 17 || wire.at(0) !== 23 || wire.at(1) !== 3 || wire.at(2) !== 3) {
      this.failed = true;
      throw new Error("TLS13_RECORD_HEADER");
    }
    const encryptedLength = wire.at(3) * 256 + wire.at(4);
    if (encryptedLength !== wire.length - 5 || encryptedLength > TLS13_CIPHERTEXT_LIMIT) {
      this.failed = true;
      throw new Error("TLS13_RECORD_LENGTH");
    }
    let header: Bytes | null = null;
    let encrypted: Bytes | null = null;
    let nonce: Bytes | null = null;
    try {
      header = copyBytes(wire, 0, 5);
      encrypted = copyBytes(wire, 5);
      nonce = this.nonce();
      const inner = gcmOpen(this.aes, nonce, header, encrypted);
      try {
        let last = inner.length - 1;
        while (last >= 0 && inner.at(last) === 0) last--;
        if (last < 0 || last > TLS13_PLAINTEXT_LIMIT ||
          (inner.at(last) !== 21 && inner.at(last) !== 22 && inner.at(last) !== 23)) {
          throw new Error("TLS13_INNER_PLAINTEXT");
        }
        const content = copyBytes(inner, 0, last);
        this.sequence++;
        return { type: inner.at(last), content };
      } finally { wipe(inner); }
    } catch (error) { this.failed = true; throw error; }
    finally {
      if (header !== null) header.close();
      if (encrypted !== null) wipe(encrypted);
      if (nonce !== null) wipe(nonce);
    }
  }

  close(): void {
    this.failed = true;
    this.aes.close();
    wipe(this.iv);
    const secret = this.secret;
    this.secret = null;
    if (secret !== null) wipe(secret);
  }
}
