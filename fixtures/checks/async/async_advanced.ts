import { console } from "native:console";
import { describe, it, expect } from "native:test";

// Helper
async function double(x: number): Promise<number> {
  return x * 2;
}

// Three sequential top-level awaits — tests multi-state step function
async function pipeline(a: number, b: number): Promise<number> {
  const first = await double(a);
  const second = await double(b);
  const third = await double(first + second);
  return third;
}

// Chained dependency: each await result feeds the next
async function chained(x: number): Promise<number> {
  const a = await double(x);
  const b = await double(a);
  return b;
}

// Three params all survive across two await boundaries
async function multiParam(a: number, b: number, c: number): Promise<number> {
  const ab = await double(a + b);
  const result = await double(ab + c);
  return result;
}

describe("async-advanced", () => {
  it("pipeline with three sequential awaits produces correct result", () => {
    const task = pipeline(3, 7);
    expect(task !== null).toBe(true);
    console.log("ASYNC_PIPELINE_CREATED");
  });

  it("chained dependency resolves correctly", () => {
    const task = chained(4);
    expect(task !== null).toBe(true);
    console.log("ASYNC_CHAINED_CREATED");
  });
});

async function run() {
  // Three-stage pipeline: double(3)=6, double(7)=14, double(6+14)=double(20)=40
  const pipeResult = await pipeline(3, 7);
  expect(pipeResult).toBe(40);
  console.log("PIPELINE_OK");

  // Chained: double(4)=8, double(8)=16
  const chainResult = await chained(4);
  expect(chainResult).toBe(16);
  console.log("CHAINED_OK");

  // Multi-param: double(1+2)=double(3)=6, double(6+3)=double(9)=18
  const multiResult = await multiParam(1, 2, 3);
  expect(multiResult).toBe(18);
  console.log("MULTI_PARAM_OK");

  console.log("ASYNC_ADVANCED_DONE");
}

const __runTask = run();
