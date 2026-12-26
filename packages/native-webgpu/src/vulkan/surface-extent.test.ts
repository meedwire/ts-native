import { expect, test } from "bun:test";
import { useConfiguredExtent } from "./surface-extent.ts";

test("Android resize can precede the consumer extent in both directions", () => {
  expect(useConfiguredExtent(true, 1, 900, 1800, 1080, 2424, 1, 1, 4096, 4096)).toBe(true);
  expect(useConfiguredExtent(true, 1, 1080, 2424, 900, 1800, 1, 1, 4096, 4096)).toBe(true);
  expect(useConfiguredExtent(true, 1, 2424, 1080, 1080, 2424, 1, 1, 4096, 4096)).toBe(true);
});

test("recreation, nonidentity transforms and unsupported dimensions retain the reported extent", () => {
  expect(useConfiguredExtent(false, 1, 900, 1800, 1080, 2424, 1, 1, 4096, 4096)).toBe(false);
  expect(useConfiguredExtent(true, 2, 900, 1800, 1080, 2424, 1, 1, 4096, 4096)).toBe(false);
  expect(useConfiguredExtent(true, 1, 900, 1800, 1080, 2424, 1080, 1, 4096, 4096)).toBe(false);
  expect(useConfiguredExtent(true, 1, 1080, 2424, 900, 1800, 1, 1, 4096, 1800)).toBe(false);
});
