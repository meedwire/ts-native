import { console } from "native:console";
import { describe, it, expect } from "native:test";

function tag(
  strings: { length: number; raw: { length: number } },
  value: number,
): number {
  console.log("RUNTIME_CORE_TAGGED_LENGTH", strings.length);
  console.log("RUNTIME_CORE_TAGGED_RAW_LENGTH", strings.raw.length);
  return value + 1;
}

describe("runtime-core-tagged-template", () => {
  it("materializes cooked/raw template objects in canonical heap runtime", () => {
    const out = tag`hello-${41}`;
    expect(out).toBe(42);
    console.log("RUNTIME_CORE_TAGGED_TEMPLATE_DONE");
  });
});
