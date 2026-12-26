// See `./README.md` for maintenance contracts and parity rules.
import { spawnSync } from "node:child_process";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

const source = `
import { console } from "native:console";
function append(dst: number[], src: number[], start: number, end: number): number {
  let i = start;
  while (i < end) {
    dst.push(src[i] ?? 0);
    i += 1;
  }
  return i;
}
function differentIndex(dst: number[], src: number[], start: number, end: number): void {
  let i = start;
  while (i < end) {
    dst.push(src[start] ?? 0);
    i += 1;
  }
}
const out = [9];
const src = [2, 8, 5, 7];
console.log(append(out, src, 1, 3.5), out.length, out[1], out[3]);
console.log(append(out, src, 0, 5), out.length, out[4], out[8]);
console.log(append(src, src, 3, 6), src.length, src[5]);
differentIndex(out, src, 0, 2);
console.log(out[10]);
function labels(dst: string[], src: (string | undefined)[], start: number, end: number): number {
  let i = start;
  while (i < end) {
    dst.push(src[i] ?? "absent");
    i += 1;
  }
  return i;
}
const text = ["prefix"];
console.log(labels(text, ["a", undefined, "b"], 0, 4), text[1], text[2], text[3], text[4]);
console.log(append(out, src, -1, 1), out[11], out[12]);
console.log(append(out, src, 0.5, 2.5), out.length);
console.log(append(out, src, 2, 1), out.length);
function blocks(dst: number[], src: number[], lengths: number[]): number {
  let i = 0;
  let j = 0;
  while (j < lengths.length) {
    const limit = i + (lengths[j] ?? 0);
    while (i < limit) {
      dst.push(src[i] ?? 0);
      i += 1;
    }
    j += 1;
  }
  return i;
}
const empty: number[] = [];
console.log(append(empty, src, 2, 2.0001), empty.length, empty[0]);
console.log(append(empty, src, 1, 1.0001), empty.length, empty[1]);
console.log(append(empty, src, 7, 9), empty.length, empty[2], empty[3]);
console.log(append(empty, src, 0, 0 / 0), empty.length);
const blocksOut = [0];
console.log(blocks(blocksOut, src, [1, 2, 0, 1]), blocksOut.length, blocksOut[1], blocksOut[4]);
`;

// Cross the source end, the initial capacity and several growth boundaries.
// Compare every prefix against the language loop, including a nonzero start.
const boundaryRuns: string[] = [];
const expectedRuns: string[] = [];
for (const start of [0, 3, 15, 16]) {
  for (const end of [0, 3, 3.25, 15.01, 16, 17, 33]) {
    const input = Array.from({ length: 16 }, (_, i) => i + 1);
    const out = [99];
    let i = start;
    while (i < end) {
      out.push(input[i] ?? 0);
      i += 1;
    }
    const id = "case" + boundaryRuns.length;
    const fields = out.map((_, index) => id + "[" + index + "]");
    boundaryRuns.push(
      "const " + id + " = [99];",
      "console.log(append(" + id + ", [" + input.join(",") + "], " + start + ", " + end + "), " +
        id + ".length, " + fields.join(", ") + ");",
    );
    expectedRuns.push([i, out.length, ...out].join(" "));
  }
}

const targets: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of targets) {
  test(arch + " guards the dense append prefix and rejects another index", () => {
    const dir = mkdtempSync(join(tmpdir(), "append-prefix-"));
    try {
      const entry = join(dir, "main.ts");
      writeFileSync(entry, source + boundaryRuns.join("\n"));
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho", optLevel: "O2" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const labels = result.assembly.match(/\.L_dense_append_loop_\d+:/g) ?? [];
      expect(labels).toHaveLength(3);
      if (process.platform !== "darwin") return;
      const asm = join(dir, "main.s");
      const exe = join(dir, "main");
      writeFileSync(asm, result.assembly);
      const options = { timeout: 20000 };
      const link = spawnSync("clang", ["-arch", arch, asm, "-o", exe], options);
      expect(link.status, String(link.stderr)).toBe(0);
      const run = spawnSync("arch", ["-" + arch, exe], options);
      expect(run.status, String(run.stderr)).toBe(0);
      expect(String(run.stdout).trim().split("\n")).toEqual([
        "4 4 8 7", "5 9 2 0", "6 7 7", "2", "4 a absent b absent",
        "1 0 2", "2.5 15", "2 15", "3 1 5", "2 2 8", "9 4 0 0", "0 4", "4 5 2 7",
        ...expectedRuns,
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
}
