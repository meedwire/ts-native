import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { JSON } from "native:json";

describe("native-json-roundtrip-basic", () => {
  it("supports parse(stringify(x)) on the canonical subset", () => {
    const source = {
      id: 11,
      ratio: 1.25,
      name: "Ada\n",
      active: true,
      note: null,
      alias: "Countess",
      tags: ["ts", "native"],
      profile: {
        age: 33,
      },
    };
    const text: string = JSON.stringify(source);
    const parsed = JSON.parse<{
      id: number;
      ratio: number;
      name: string;
      active: boolean;
      note: null;
      alias?: string;
      city?: string;
      tags: string[];
      profile: { age: number };
    }>(text);
    expect(parsed.id).toBe(11);
    expect(parsed.ratio > 1).toBe(true);
    expect(parsed.active).toBe(true);
    expect(parsed.note).toBe(null);
    expect(parsed.alias).toBe("Countess");
    expect(parsed.city).toBe(undefined);
    expect(parsed.tags.length).toBe(2);
    expect(parsed.tags[0]).toBe("ts");
    expect(parsed.profile.age).toBe(33);
    expect(parsed.name).toBe("Ada\n");
    console.log("NATIVE_JSON_ROUNDTRIP_BASIC_DONE");
  });
});
