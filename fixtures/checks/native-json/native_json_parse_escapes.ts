import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { JSON } from "native:json";

describe("native-json-parse-escapes", () => {
  it("supports JSON escapes on the canonical subset", () => {
    const text = JSON.parse<string>("\"A\\n\\t\\\\\\\"\\/\"");
    expect(text).toBe("A\n\t\\\"/");
    expect(JSON.parse<string>("\"\\u0041\\u00e7\\u20ac\\ud83d\\ude42 \u00e9\"")).toBe("A\u00e7\u20ac\u{1f642} \u00e9");
    expect(JSON.parse<{ t: string }>("{\"\\u0074\":\"\\u00E9\"}").t).toBe("\u00e9");
    console.log("NATIVE_JSON_PARSE_ESCAPES_DONE");
  });
});
