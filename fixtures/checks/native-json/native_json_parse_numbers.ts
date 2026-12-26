import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { JSON } from "native:json";
import { performance } from "native:performance";

describe("native-json-parse-numbers", () => {
  it("supports decimal and exponent numbers", () => {
    const values = JSON.parse<number[]>("[1.25,-0.5,6.02e2,-3E-1]");
    expect(values.length).toBe(4);
    console.log("JSON_PARSE_NOW", performance.now());
    console.log("JSON_PARSE_NUM_0", values[0]);
    console.log("JSON_PARSE_NUM_1", values[1]);
    console.log("JSON_PARSE_NUM_2", values[2]);
    console.log("JSON_PARSE_NUM_3", values[3]);

    const obj = JSON.parse<{ ratio: number; score: number }>(
      "{\"ratio\":1.25,\"score\":-2.5e3}",
    );
    console.log("JSON_PARSE_OBJ_RATIO", obj.ratio);
    console.log("JSON_PARSE_OBJ_SCORE", obj.score);
    console.log("NATIVE_JSON_PARSE_NUMBERS_DONE");
  });
});
