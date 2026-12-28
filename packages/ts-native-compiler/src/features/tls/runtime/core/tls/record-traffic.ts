/** One direction of a connection's record protection, whatever the version negotiated. */
import type { Bytes } from "../bytes";

export const TLS12 = 0x0303;
export const TLS13 = 0x0304;
/** The versions one end accepts, both included. */
export type VersionRange = { min: number; max: number };

export interface RecordTraffic {
  readonly version: number;
  /** Records made or read under this key. */
  sequence: number;
  /** Takes at most 2^14 bytes; the record is the caller's. */
  seal(type: number, content: Bytes): Bytes;
  /** A whole record, header included (borrowed); the content is the caller's. A record that does not hold ends the key's use. */
  open(wire: Bytes): { type: number; content: Bytes };
  close(): void;
}
