/** Incremental HTTP/2 frame boundaries (RFC 9113 §4); payload storage has explicit ownership. */
import { Bytes } from "../../../tls/runtime/core/bytes";

/** SETTINGS_MAX_FRAME_SIZE's initial value: the largest payload before the peer allows more. */
export const MAX_FRAME = 16384;
/** The default bound of bytes waiting for a frame to complete. */
export const MAX_INPUT = 65536;
export const PREFACE = "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n";

export class Frame {
  type: number;
  flags: number;
  stream: number;
  payload: Bytes;
  constructor(type: number, flags: number, stream: number, payload: Bytes) {
    this.type = type;
    this.flags = flags;
    this.stream = stream;
    this.payload = payload;
  }
  close(): void { this.payload.close(); }
}

/** The 32-bit big-endian word at `offset`. */
export function frameRead32(input: Bytes, offset: number): number {
  return input.at(offset) * 16777216 + input.at(offset + 1) * 65536 + input.at(offset + 2) * 256 + input.at(offset + 3);
}

/** Appends `value` as a 32-bit big-endian word. */
export function frameWrite32(output: Bytes, value: number): void {
  output.push(Math.floor(value / 16777216) % 256);
  output.push(Math.floor(value / 65536) % 256);
  output.push(Math.floor(value / 256) % 256);
  output.push(value % 256);
}

/** Appends one frame: the 9-byte header, then `length` bytes of `payload` from `start`. */
export function appendFrame(output: Bytes, type: number, flags: number, stream: number,
  payload: Bytes, start: number = 0, length: number = -1, maxFrame: number = MAX_FRAME): void {
  const count = length < 0 ? payload.length - start : length;
  if (count > maxFrame || count < 0 || stream < 0 || stream > 2147483647) throw new Error("H2_FRAME_RANGE");
  output.reserve(output.length + count + 9);
  output.push(Math.floor(count / 65536));
  output.push(Math.floor(count / 256) % 256);
  output.push(count % 256);
  output.push(type);
  output.push(flags);
  frameWrite32(output, stream);
  if (count > 0) output.append(payload, start, count);
}

/**
 * Cuts the input into frames. A frame longer than `maxFrame` (our
 * SETTINGS_MAX_FRAME_SIZE) is H2_FRAME_SIZE_ERROR; more than `maxInput` bytes
 * waiting at once is H2_INPUT_LIMIT.
 */
export class FrameReader {
  input: Bytes;
  position: number;
  frames: number;
  compactions: number;
  maxFrame: number;
  maxInput: number;
  constructor(maxFrame: number = MAX_FRAME, maxInput: number = MAX_INPUT) {
    this.input = new Bytes();
    this.position = 0;
    this.frames = 0;
    this.compactions = 0;
    this.maxFrame = maxFrame;
    this.maxInput = maxInput;
  }
  feed(bytes: Bytes): void {
    if (this.position > 0) {
      const next = new Bytes();
      next.append(this.input, this.position);
      this.input.close();
      this.input = next;
      this.position = 0;
      this.compactions++;
    }
    if (this.input.length + bytes.length > this.maxInput) throw new Error("H2_INPUT_LIMIT");
    this.input.append(bytes);
  }
  /** Bytes waiting for the rest of their frame. */
  pending(): number { return this.input.length - this.position; }
  next(): Frame | null {
    if (this.input.length - this.position < 9) return null;
    const offset = this.position;
    const length = this.input.at(offset) * 65536 + this.input.at(offset + 1) * 256 + this.input.at(offset + 2);
    if (length > this.maxFrame) throw new Error("H2_FRAME_SIZE_ERROR");
    if (this.input.length - offset < length + 9) return null;
    const payload = new Bytes(length === 0 ? 1 : length);
    payload.append(this.input, offset + 9, length);
    const frame = new Frame(this.input.at(offset + 3), this.input.at(offset + 4), frameRead32(this.input, offset + 5) % 2147483648, payload);
    this.position = offset + length + 9;
    this.frames++;
    return frame;
  }
  close(): void { this.input.close(); }
}
