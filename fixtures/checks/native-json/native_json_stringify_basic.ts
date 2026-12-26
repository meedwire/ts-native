import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { JSON } from "native:json";

describe("native-json-stringify-basic", () => {
  it("supports null/bool/int/number/string/array/object", () => {
    expect(JSON.stringify(null)).toBe("null");
    expect(JSON.stringify(true)).toBe("true");
    expect(JSON.stringify(42)).toBe("42");
    expect(JSON.stringify(1.25)).toBe("1.25");
    expect(JSON.stringify("Ada\n\b\f")).toBe("\"Ada\\n\\b\\f\"");
    expect(JSON.stringify([1, "x", true, null])).toBe("[1,\"x\",true,null]");
    expect(
      JSON.stringify({
        id: 1,
        ratio: 1.25,
        name: "Ada",
        active: true,
        meta: undefined,
      }),
    ).toBe("{\"id\":1,\"ratio\":1.25,\"name\":\"Ada\",\"active\":true}");
    console.log("NATIVE_JSON_STRINGIFY_BASIC_DONE");
  });
});
