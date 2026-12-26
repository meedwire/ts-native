import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { JSON } from "native:json";

describe("native-json-parse-basic", () => {
  it("supports object/array/string/int/bool/null", () => {
    const obj = JSON.parse<{
      id: number;
      name: string;
      active: boolean;
      note: null;
      alias?: string;
      city?: string;
      profile: { age: number };
      tags: string[];
    }>(
      "{\"id\":7,\"name\":\"Ada\",\"active\":true,\"note\":null,\"alias\":\"Countess\",\"profile\":{\"age\":30},\"tags\":[\"ts\",\"native\"]}",
    );
    expect(obj.id).toBe(7);
    expect(obj.name).toBe("Ada");
    expect(obj.active).toBe(true);
    expect(obj.note).toBe(null);
    expect(obj.alias).toBe("Countess");
    expect(obj.city).toBe(undefined);
    expect(obj.profile.age).toBe(30);
    expect(obj.tags.length).toBe(2);
    expect(obj.tags[0]).toBe("ts");
    expect(obj["name"]).toBe("Ada");
    obj.profile.age = 31;
    expect(obj.profile?.age).toBe(31);

    const arr = JSON.parse<number[]>("[1,2,3]");
    expect(arr.length).toBe(3);

    const text = JSON.parse<string>("\"Ada\\n\"");
    expect(text).toBe("Ada\n");
    const boolValue = JSON.parse<boolean>("true");
    expect(boolValue).toBe(true);
    const nullValue = JSON.parse<null>("null");
    expect(nullValue).toBe(null);
    console.log("NATIVE_JSON_PARSE_BASIC_DONE");
  });
});
