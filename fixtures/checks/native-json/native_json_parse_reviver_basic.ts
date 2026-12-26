import { console } from "native:console";
import { describe, expect, it } from "native:test";
import { JSON } from "native:json";

describe("native-json-parse-reviver-basic", () => {
  it("walks depth-first post-order and transforms the result", () => {
    let visitCount = 0;
    let sawAge = false;
    let sawFirstTag = false;
    let sawId = false;
    const parsed = JSON.parse(
      "{\"id\":7,\"profile\":{\"age\":33},\"tags\":[\"ts\",\"native\"]}",
      (key, value) => {
        visitCount = visitCount + 1;
        if (key === "age" && value === 33) {
          sawAge = true;
          return 34;
        }
        if (key === "0" && value === "ts") {
          sawFirstTag = true;
          return "TS";
        }
        if (key === "id") {
          sawId = true;
          return undefined;
        }
        if (key === "") return "REVIVED_ROOT";
        return value;
      },
    );
    expect(parsed).toBe("REVIVED_ROOT");
    expect(sawAge).toBe(true);
    expect(sawFirstTag).toBe(true);
    expect(sawId).toBe(true);
    expect(visitCount > 0).toBe(true);

    const root = JSON.parse(
      "{\"ok\":true}",
      (key, value) => (key === "" ? 1 : value),
    );
    expect(root).toBe(1);
    console.log("NATIVE_JSON_PARSE_REVIVER_BASIC_DONE");
  });
});
