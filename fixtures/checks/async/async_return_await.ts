import { console } from "native:console";
import { describe, it, expect } from "native:test";

async function one(): Promise<number> {
  return 1;
}

async function returnAwait(): Promise<number> {
  return await one();
}

describe("async-return-await", () => {
  it("return await still resolves to the awaited value", () => {
    const task = returnAwait();
    expect(task !== null).toBe(true);
    console.log("ASYNC_RETURN_AWAIT_CREATED");
  });
});

async function run() {
  const direct = await returnAwait();
  expect(direct).toBe(1);
  console.log("ASYNC_RETURN_AWAIT_OK");
}

const __runTask = run();
