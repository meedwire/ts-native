import { expect, test } from "bun:test";
import { join, resolve } from "node:path";

// ART gives a field of the system the name 0x008000006f9ff9a0: as `usize`, a number, it ends the program (KNOWN_ISSUES §656).
test("what names a method or a field of Java crosses as `ptr` in every package", async () => {
  const packages = resolve(import.meta.dir, "../.."), wrong: string[] = [];
  let seen = 0;
  for (const path of new Bun.Glob("*/src/**/*.ts").scanSync(packages)) {
    if (path.includes("node_modules")) continue;
    for (const line of (await Bun.file(join(packages, path)).text()).split("\n")) {
      const said = /\.fn<\((.*)\) => (\w+)>\("(\w+)"\)/.exec(line);
      if (said === null) continue;
      const names = /^Get(Static)?(Method|Field)ID$/.test(said[3] ?? "");
      if (names) seen += 1;
      if ((names && said[2] !== "ptr") || (/\benv: /.test(said[1] ?? "") && /\b(method|field): (?!ptr\b)/.test(said[1] ?? ""))) wrong.push(`${path}: ${line.trim()}`);
    }
  }
  expect(wrong).toEqual([]);
  expect(seen).toBeGreaterThan(8);
});
