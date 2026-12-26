// Typed port of Node's test/common/http2.js (v22.22.2): an HTTP/2 testing tool
// used to create mock frames for direct testing of HTTP/2 endpoints. The frame
// bytes live in a plain field where Node keys them by a module Symbol
// (kFrameData): TS Native Strong has no computed member names, and the tests
// only read them through `.data`.
import { Buffer } from "native:buffer";
import "native:string";

const FLAG_EOS = 0x1;
const FLAG_ACK = 0x1;
const FLAG_EOH = 0x4;
const FLAG_PADDED = 0x8;
const PADDING = Buffer.alloc(255);

export const kClientMagic = Buffer.from("505249202a20485454502f322" +
                                        "e300d0a0d0a534d0d0a0d0a", "hex");

export const kFakeRequestHeaders = Buffer.from("828684410f7777772e65" +
                                               "78616d706c652e636f6d", "hex");


export const kFakeResponseHeaders = Buffer.from("4803333032580770726976617465611d" +
                                                "4d6f6e2c203231204f63742032303133" +
                                                "2032303a31333a323120474d546e1768" +
                                                "747470733a2f2f7777772e6578616d70" +
                                                "6c652e636f6d", "hex");

function isUint32(val: number): boolean {
  return val >>> 0 === val;
}

function isUint24(val: number): boolean {
  return val >>> 0 === val && val <= 0xFFFFFF;
}

function isUint8(val: number): boolean {
  return val >>> 0 === val && val <= 0xFF;
}

function write32BE(array: Buffer, pos: number, val: number): void {
  if (!isUint32(val))
    throw new RangeError("val is not a 32-bit number");
  array[pos++] = (val >> 24) & 0xff;
  array[pos++] = (val >> 16) & 0xff;
  array[pos++] = (val >> 8) & 0xff;
  array[pos++] = val & 0xff;
}

function write24BE(array: Buffer, pos: number, val: number): void {
  if (!isUint24(val))
    throw new RangeError("val is not a 24-bit number");
  array[pos++] = (val >> 16) & 0xff;
  array[pos++] = (val >> 8) & 0xff;
  array[pos++] = val & 0xff;
}

function write8(array: Buffer, pos: number, val: number): void {
  if (!isUint8(val))
    throw new RangeError("val is not an 8-bit number");
  array[pos] = val;
}

export class Frame {
  frameData: Buffer;

  constructor(length: number, type: number, flags: number, id: number) {
    this.frameData = Buffer.alloc(9);
    write24BE(this.frameData, 0, length);
    write8(this.frameData, 3, type);
    write8(this.frameData, 4, flags);
    write32BE(this.frameData, 5, id);
  }

  get data(): Buffer {
    return this.frameData;
  }
}

export class SettingsFrame extends Frame {
  constructor(ack: boolean = false) {
    let flags = 0;
    if (ack)
      flags |= FLAG_ACK;
    super(0, 4, flags, 0);
  }
}

export class HeadersFrame extends Frame {
  constructor(id: number, payload: Buffer, padlen: number = 0, final: boolean = false) {
    let len = payload.length;
    let flags = FLAG_EOH;
    if (final) flags |= FLAG_EOS;
    const buffers = [payload];
    if (padlen > 0) {
      buffers.unshift(Buffer.from([padlen]));
      buffers.push(PADDING.slice(0, padlen));
      len += padlen + 1;
      flags |= FLAG_PADDED;
    }
    super(len, 1, flags, id);
    buffers.unshift(this.frameData);
    this.frameData = Buffer.concat(buffers);
  }
}

export class PingFrame extends Frame {
  constructor(ack: boolean = false) {
    const buffers = [Buffer.alloc(8)];
    super(8, 6, ack ? 1 : 0, 0);
    buffers.unshift(this.frameData);
    this.frameData = Buffer.concat(buffers);
  }
}

export class AltSvcFrame extends Frame {
  constructor(size: number) {
    const buffers = [Buffer.alloc(size)];
    super(size, 10, 0, 0);
    buffers.unshift(this.frameData);
    this.frameData = Buffer.concat(buffers);
  }
}
