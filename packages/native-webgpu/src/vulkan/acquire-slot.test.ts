import { expect, test } from "bun:test";
import { VulkanAcquireSlots } from "./acquire-slot.ts";

test("a retry keeps the semaphore, a submitted wait rotates it once", () => {
  const slots = new VulkanAcquireSlots();
  slots.next = 41;
  slots.spare = 42;
  expect(slots.submitWait()).toBe(false);
  expect(slots.next).toBe(41);
  expect(slots.reserve(2)).toBe(true);
  expect(slots.reserve(3)).toBe(false);
  expect(slots.image).toBe(2);
  expect(slots.next).toBe(41);
  expect(slots.submitWait()).toBe(true);
  expect(slots.image).toBe(-1);
  expect(slots.next).toBe(42);
  expect(slots.reserve(0)).toBe(true);
  expect(slots.submitWait()).toBe(true);
  expect(slots.next).toBe(41);
});
