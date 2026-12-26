import { test, expect } from "bun:test";
import { readFileSync } from "fs";
import { resolve } from "path";

test("events feature contract scaffold", () => {
  const contractPath = resolve(import.meta.dir, "feature.contract.json");
  const contract = JSON.parse(readFileSync(contractPath, "utf8")) as { id?: string; slug?: string };
  expect(contract.id).toBe("native:events");
  expect(contract.slug).toBe("events");
});
