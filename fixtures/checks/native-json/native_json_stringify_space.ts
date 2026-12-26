import { console } from "native:console";
import { describe, expect, it } from "native:test";
import { JSON } from "native:json";

describe("native-json-stringify-space", () => {
  it("clamps numeric space and truncates string space", () => {
    expect(JSON.stringify({ id: 1 }, null, 20)).toBe("{\n          \"id\": 1\n}");
    expect(JSON.stringify({ id: 1 }, null, "0123456789XYZ")).toBe(
      "{\n0123456789\"id\": 1\n}",
    );
    console.log("NATIVE_JSON_STRINGIFY_SPACE_DONE");
  });
});
