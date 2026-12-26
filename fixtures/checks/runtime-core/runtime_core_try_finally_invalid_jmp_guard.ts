import { console } from "native:console";
import { describe, it, expect } from "native:test";

function invokeWithFinally(callback: () => void): number {
  let marker = 0;
  try {
    callback();
  } finally {
    marker += 1;
    console.log("RUNTIME_CORE_TRY_FINALLY_MARKER", marker);
  }
  return marker;
}

describe("runtime-core-exception-boundary", () => {
  it("guards try/finally rethrow without outer catch", () => {
    const marker = invokeWithFinally(() => {
      throw new Error("boom");
    });

    expect(marker).toBe(1);
    console.log("RUNTIME_CORE_TRY_FINALLY_INVALID_JMP_GUARD_DONE");
  });
});
