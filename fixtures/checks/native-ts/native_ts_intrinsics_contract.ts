import { console } from "native:console";
import { describe, expect, it } from "native:test";
import {
  __ntsc_string_byte_at_native as byteAt,
  __ntsc_string_length_native as length,
  __ntsc_time_now_native as nowMs,
} from "native:ts";

describe("native-ts-intrinsics-contract", () => {
  it("supports canonical intrinsic imports and aliases", () => {
    expect(length("native")).toBe(6);
    expect(byteAt("AZ", 1)).toBe(90);
    expect(nowMs() > 0).toBe(true);
    console.log("NATIVE_TS_INTRINSICS_DONE");
  });
});
