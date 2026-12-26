/** Incremental TLS 1.3 handshake-message framing across authenticated records. */
import { Bytes } from "../bytes";
import { copyBytes, wipe } from "../tls/crypto";

export const TLS13_HANDSHAKE_BUFFER_LIMIT = 65536;

export class HandshakeInput {
  buffered: Bytes;
  closed: boolean;

  constructor() {
    this.buffered = new Bytes(512);
    this.closed = false;
  }

  feed(plaintext: Bytes): void {
    if (this.closed) throw new Error("TLS13_HANDSHAKE_CLOSED");
    if (this.buffered.length + plaintext.length > TLS13_HANDSHAKE_BUFFER_LIMIT) {
      this.close();
      throw new Error("TLS13_HANDSHAKE_LIMIT");
    }
    this.buffered.append(plaintext);
  }

  /** Returns one owned complete handshake message, or null when more bytes are needed. */
  next(): Bytes | null {
    if (this.closed) throw new Error("TLS13_HANDSHAKE_CLOSED");
    if (this.buffered.length < 4) return null;
    const messageLength = this.buffered.at(1) * 65536 +
      this.buffered.at(2) * 256 + this.buffered.at(3);
    const total = messageLength + 4;
    if (total > TLS13_HANDSHAKE_BUFFER_LIMIT) {
      this.close();
      throw new Error("TLS13_HANDSHAKE_LIMIT");
    }
    if (this.buffered.length < total) return null;
    const message = copyBytes(this.buffered, 0, total);
    try {
      const residual = copyBytes(this.buffered, total);
      wipe(this.buffered);
      this.buffered = residual;
      return message;
    } catch (error) { wipe(message); this.close(); throw error; }
  }

  close(): void {
    this.closed = true;
    wipe(this.buffered);
  }
}
