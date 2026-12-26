import { console } from "native:console";
import { Buffer } from "native:buffer";
import { describe, it, expect } from "native:test";

describe("buffer-basic", () => {
  it("stores byte values", () => {
    const bytes = Buffer.alloc(3);
    bytes.writeUInt8(16, 0);
    bytes.writeUInt8(255, 1);
    // As in Node: a value outside 0..255 is a RangeError, not a wrap.
    let rejected = false;
    try {
      bytes.writeUInt8(260, 2);
    } catch (error) {
      rejected = error instanceof RangeError;
    }
    bytes.writeUInt8(4, 2);
    expect(rejected).toBe(true);
    expect(bytes.length).toBe(3);
    expect(bytes.readUInt8(0)).toBe(16);
    expect(bytes.readUInt8(1)).toBe(255);
    expect(bytes.readUInt8(2)).toBe(4);
    console.log("BUFFER_DONE");
  });
});
