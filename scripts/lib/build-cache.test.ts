// Selo por conteudo (scripts/lib/build-cache.ts): `touch` nao invalida, edicao real invalida, voltar ao texto original restaura o selo.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceStamp } from "./build-cache.ts";

test("selo por conteudo: touch nao invalida, edicao real invalida", () => {
  const root = mkdtempSync(join(tmpdir(), "ntui-stamp-"));
  spawnSync("git", ["init", "-q"], { cwd: root });
  const file = join(root, "a.ts");
  writeFileSync(file, "export const a = 1;\n");
  const before = sourceStamp(root, ["."]);
  const later = new Date(Date.now() + 5000);
  utimesSync(file, later, later);
  expect(sourceStamp(root, ["."])).toBe(before);
  writeFileSync(file, "export const a = 2;\n");
  const edited = sourceStamp(root, ["."]);
  expect(edited).not.toBe(before);
  writeFileSync(file, "export const a = 1;\n");
  expect(sourceStamp(root, ["."])).toBe(before);
});
