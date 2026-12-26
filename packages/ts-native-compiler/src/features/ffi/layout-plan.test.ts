import { expect, test } from "bun:test";
import {
  DEFAULT_FFI_LAYOUT_ABI,
  createFfiArrayLayout,
  createFfiPointerLayout,
  createFfiScalarLayout,
  describeFfiLayout,
  planFfiLayout,
} from "./layout-plan.ts";

test("ffi runtime layout keeps lp64 pointer metrics stable", () => {
  const planned = planFfiLayout(createFfiScalarLayout("ptr"));
  expect(planned.kind).toBe("scalar");
  if (planned.kind !== "scalar") throw new Error("unreachable");
  expect(planned.size).toBe(DEFAULT_FFI_LAYOUT_ABI.pointerSize);
  expect(planned.align).toBe(DEFAULT_FFI_LAYOUT_ABI.pointerAlign);
});

test("ffi runtime layout describes arrays canonically", () => {
  const layout = createFfiArrayLayout(createFfiScalarLayout("u8"), 4);
  expect(describeFfiLayout(layout)).toBe("[u8;4]");
});

test("ffi runtime layout distingue utf8 de ptr<u8>", () => {
  const rawBytes = createFfiPointerLayout("raw", createFfiScalarLayout("u8"));
  const cString = createFfiPointerLayout("utf8");

  expect(describeFfiLayout(rawBytes)).toBe("ptr<u8>");
  expect(describeFfiLayout(cString)).toBe("utf8");
});

test("ffi runtime layout inclui i64 e u64 no conjunto escalar", () => {
  const signed = planFfiLayout(createFfiScalarLayout("i64"));
  const unsigned = planFfiLayout(createFfiScalarLayout("u64"));

  expect(signed.kind).toBe("scalar");
  expect(unsigned.kind).toBe("scalar");
  if (signed.kind !== "scalar" || unsigned.kind !== "scalar") {
    throw new Error("unreachable");
  }
  expect(signed.size).toBe(8);
  expect(signed.align).toBe(8);
  expect(unsigned.size).toBe(8);
  expect(unsigned.align).toBe(8);
});
