import { expect, test } from "bun:test";
import { VulkanCompletedCommandSlot } from "./command-buffer-slot.ts";

test("only one encoder can claim a completed command buffer", () => {
  const slot = new VulkanCompletedCommandSlot();
  expect(slot.take()).toBe(0);
  expect(slot.retain(11)).toBe(true);
  expect(slot.take()).toBe(11);
  expect(slot.take()).toBe(0);
  expect(slot.retain(11)).toBe(true);
  expect(slot.take()).toBe(11);
});

test("overflow stays with the caller and devices never share command buffers", () => {
  const first = new VulkanCompletedCommandSlot();
  const other = new VulkanCompletedCommandSlot();
  expect(first.retain(22)).toBe(true);
  expect(first.retain(33)).toBe(false);
  expect(other.take()).toBe(0);
  expect(first.take()).toBe(22);
  expect(first.take()).toBe(0);
});
