import { console } from "native:console";
import { describe, expect, it } from "native:test";
import { JSON } from "native:json";

describe("native-json-stringify-replacer-array", () => {
  it("filters object properties with a whitelist array", () => {
    const text = JSON.stringify(
      {
        id: 1,
        name: "Ada",
        hidden: true,
      },
      ["name", "id", "name"],
    );
    expect(text).toBe("{\"name\":\"Ada\",\"id\":1}");
    expect(JSON.stringify(["x", "y"], ["0"])).toBe("[\"x\",\"y\"]");
    console.log("NATIVE_JSON_STRINGIFY_REPLACER_ARRAY_DONE");
  });
});
