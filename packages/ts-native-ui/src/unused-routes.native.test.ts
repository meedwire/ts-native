import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../.."), PARTS = ["Stack", "Tabs", "Drawer"];

/** Which of PARTS something in the program made of TEXT points to: what nobody points to does not go to the binary. */
function held(text: string): string[] {
  const folder = mkdtempSync(join(tmpdir(), "unused-routes-")), entry = join(folder, "app.ts");
  try {
    writeFileSync(entry, text);
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", entry, "-S", "-o", join(folder, "app.s")], { cwd: ROOT, env: { ...process.env, NTSC_ALLOW_NO_PROVIDER: "1" } });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    const lines = readFileSync(join(folder, "app.s"), "utf8").split("\n");
    return PARTS.filter((name) => lines.some((line) => new RegExp(`__ntsc_fn_${name}(?![\\w$:])`).test(line) && !line.trimStart().startsWith(".")));
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

test("an app that has no Stack, Tabs or Drawer does not carry them, and one that has Tabs carries only that", () => {
  const kit = resolve(import.meta.dir, "index.ts");
  expect(held(`import { signal } from "${kit}";\nimport { console } from "native:console";\nconsole.log(String(signal(1).get()));\n`)).toEqual([]);
  expect(held(`import { Tabs, isElement } from "${kit}";\nimport { console } from "native:console";\nconsole.log(String(isElement(Tabs({ children: [] }))));\n`)).toEqual(["Tabs"]);
}, 300_000);
