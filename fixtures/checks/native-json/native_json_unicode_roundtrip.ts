import { console } from "native:console";
import { describe, expect, it } from "native:test";
import { JSON } from "native:json";
import "native:string";

describe("native-json-unicode-roundtrip", () => {
  it("supports stable BMP unicode escapes in dynamic and typed paths", () => {
    const text = "{\"name\":\"\\u0041\\u00E9\",\"city\":\"\\u00F3rbita\"}";
    const dynamic = JSON.parse<string>("\"\\u0041\\u00E9\"");
    const typed = JSON.parse<{ name: string; city: string }>(text);
    expect(dynamic.charCodeAt(0)).toBe(65);
    expect(dynamic.charCodeAt(1)).toBe(233);
    expect(typed.name.charCodeAt(0)).toBe(65);
    expect(typed.name.charCodeAt(1)).toBe(233);
    expect(typed.city.charCodeAt(0)).toBe(243);
    expect(typed.city.charCodeAt(1)).toBe(114);
    const roundtrip = JSON.parse<{ name: string; city: string }>(
      JSON.stringify({ name: dynamic, city: typed.city }),
    );
    expect(roundtrip.name.charCodeAt(1)).toBe(233);
    expect(roundtrip.city.charCodeAt(0)).toBe(243);
    console.log("NATIVE_JSON_UNICODE_ROUNDTRIP_DONE");
  });
});

// UTF-8 literals must cross a standards-compliant external JSON reader intact.
// Include controls to force the slow quoting path as well as the fast path.
const utf8 = "Olá 👋 世界";
expect(JSON.stringify(utf8)).toBe('"Olá 👋 世界"');
expect(JSON.stringify("Olá\u0000👋\n世界")).toBe('"Olá\\u0000👋\\n世界"');
expect(JSON.stringify({ "世界": utf8 })).toBe('{"世界":"Olá 👋 世界"}');
console.log(JSON.stringify(utf8));
console.log(JSON.stringify("Olá\u0000👋\n世界"));
