import { console } from "native:console";
import { describe, it, expect } from "native:test";

function dynamic(value: unknown): unknown { return value; }

describe("value-core-truthiness", () => {
  it("applies truthiness without conflating nullish and numeric zero", () => {
    let score = 0;

    if (dynamic("")) score = score + 100;
    else score = score + 1;

    if (dynamic("ok")) score = score + 2;
    else score = score + 200;

    if (dynamic(0)) score = score + 300;
    else score = score + 4;

    if (dynamic(false)) score = score + 500;
    else score = score + 8;

    if (dynamic(undefined)) score = score + 700;
    else score = score + 16;

    if (dynamic(null)) score = score + 900;
    else score = score + 32;

    expect(score).toBe(63);
    console.log("VALUE_CORE_TRUTHINESS_DONE");
  });
});
