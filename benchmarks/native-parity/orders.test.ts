import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { orders } from "./ts/orders";

// Requires kotlinc. Without it, compare the on-screen text of the APKs instead.
const kotlinc = Bun.which("kotlinc");
const fields = ["id", "status", "created", "client", "total", "phone", "payment", "source", "items", "product"] as const;

test("ts table has 1000 distinct, fully populated orders", () => {
  expect(orders.length).toBe(1000);
  expect(new Set(orders.map(o => o.id)).size).toBe(1000);
  for (const o of orders) for (const f of fields) expect(String(o[f])).not.toMatch(/^$|undefined|NaN/);
});

test.skipIf(kotlinc === null)("kotlin and ts tables match", () => {
  const dir = mkdtempSync(join(tmpdir(), "parity-"));
  const main = join(dir, "Main.kt");
  const row = fields.map(f => "o." + f).join(", ");
  writeFileSync(main, `package parity\nfun main() { for (o in ORDERS) println(listOf<Any>(${row}).joinToString("|")) }\n`);
  const jar = join(dir, "orders.jar");
  execFileSync(kotlinc!, [join(import.meta.dir, "shared/Orders.kt"), main, "-include-runtime", "-d", jar]);
  expect(existsSync(jar)).toBe(true);
  const lines = execFileSync("java", ["-Dfile.encoding=UTF-8", "-Dstdout.encoding=UTF-8", "-jar", jar], { encoding: "utf8" }).trim().split("\n");
  expect(lines).toEqual(orders.map(o => fields.map(f => String(o[f])).join("|")));
}, 120000);
