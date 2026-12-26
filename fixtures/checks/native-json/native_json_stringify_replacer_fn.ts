import { console } from "native:console";
import { describe, expect, it } from "native:test";
import { JSON } from "native:json";

describe("native-json-stringify-replacer-fn", () => {
  it("applies replacer function and pretty prints", () => {
    const text = JSON.stringify(
      {
        id: 1,
        debug: true,
        tags: ["ts", "native"],
        note: null,
      },
      (key, value) => {
        if (key === "debug") return undefined;
        if (key === "id") return 7;
        if (key === "1") return undefined;
        return value;
      },
      2,
    );
    expect(text).toBe(
      "{\n  \"id\": 7,\n  \"tags\": [\n    \"ts\",\n    null\n  ],\n  \"note\": null\n}",
    );
    console.log("NATIVE_JSON_STRINGIFY_REPLACER_FN_DONE");
  });
});
