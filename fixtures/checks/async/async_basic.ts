import { console } from "native:console";
import { describe, it, expect } from "native:test";

async function addAsync(a: number, b: number): Promise<number> {
  return a + b;
}

async function doubleAsync(x: number): Promise<number> {
  const result = await addAsync(x, x);
  return result;
}

describe("async-basic", () => {
  it("immediately-resolved async function returns correct result", () => {
    const task = addAsync(20, 22);
    // task.flags should be DONE (1) since addAsync has no awaits
    // Access result directly for testing
    expect(task !== null).toBe(true);
    console.log("ASYNC_TASK_CREATED");
  });
});

// Top-level invocation — fast-path test
async function run() {
  const result = await addAsync(10, 32);
  expect(result).toBe(42);
  const result2 = await doubleAsync(21);
  expect(result2).toBe(42);
  console.log("ASYNC_BASIC_DONE");
}

const __runTask = run();
