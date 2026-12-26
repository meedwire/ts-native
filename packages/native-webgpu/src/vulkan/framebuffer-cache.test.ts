import { expect, test } from "bun:test";
import { VulkanImageFramebuffer } from "./framebuffer-cache";

test("a swapchain image keeps one framebuffer for its original pass until teardown", () => {
  const image = new VulkanImageFramebuffer();
  expect(image.lookup(7)).toBe(0);
  expect(image.retain(7, 101)).toBe(true);
  expect(image.lookup(7)).toBe(101);
  expect(image.lookup(8)).toBe(0);
  expect(image.retain(8, 102)).toBe(false);
  expect(image.lookup(7)).toBe(101);
  expect(image.take()).toBe(101);
  expect(image.take()).toBe(0);
  expect(image.lookup(7)).toBe(0);
});

test("two images with identical dimensions and render passes never share a framebuffer", () => {
  const a = new VulkanImageFramebuffer();
  const b = new VulkanImageFramebuffer();
  a.retain(7, 101);
  b.retain(7, 102);
  expect(a.take()).toBe(101);
  expect(b.lookup(7)).toBe(102);
});
