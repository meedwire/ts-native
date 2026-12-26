import { console } from "native:console";
import { describe, it, expect } from "native:test";

function tag(strings: TemplateStringsArray, value: number): number {
  console.log(strings[0]);
  const _raw = strings.raw[0];
  console.log("TAG_RAW_ACCESS");
  return value + 1;
}

describe("tagged-template-basic", () => {
  it("calls tag function and accesses strings/raw", () => {
    const out = tag`hello-${41}`;
    expect(out).toBe(42);
    console.log("TAGGED_TEMPLATE_DONE");
  });
});
