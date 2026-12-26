import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { dispatchSource } from "./dispatch.ts";
import { readRnContract } from "./contract.ts";

test("compiled dispatcher preserves numbers, boolean, Unicode, NUL and errors", () => {
  const root = mkdtempSync(resolve(tmpdir(), "ntsc-rn-dispatch-"));
  try {
    writeFileSync(resolve(root, "transport.ts"), readFileSync(new URL("./transport.ts.template", import.meta.url), "utf8"));
    const entry = resolve(root, "native.ts");
    writeFileSync(entry, `export function echo(text: string): string { return text; }
export function add(a: number, b: number): number { return a + b; }
export function invert(value: boolean): boolean { return !value; }
export function fail(): void { throw new Error("boom"); }
export function done(): void {}
`);
    writeFileSync(resolve(root, "dispatch.ts"), dispatchSource(readRnContract(entry, "canary"), "./native"));
    const large = "Olá 👋\u0000世界 ".repeat(64);
    const inputs = [
      { method: "echo", strings: ["Olá 👋\u0000世界"], numbers: [], booleans: [] },
      { method: "add", strings: [], numbers: [-3.5, 45.5], booleans: [] },
      { method: "invert", strings: [], numbers: [], booleans: [true] },
      { method: "fail", strings: [], numbers: [], booleans: [] },
      { method: "unknown", strings: [], numbers: [], booleans: [] },
      { method: "echo", strings: [large], numbers: [], booleans: [] },
      { method: "done", strings: [], numbers: [], booleans: [] },
      { method: "add", strings: [], numbers: [1], booleans: [] },
    ];
    writeFileSync(resolve(root, "main.ts"), `import { dispatch } from "./dispatch";\nimport { console } from "native:console";\n` + inputs.map(input => `console.log(dispatch(${JSON.stringify(Buffer.from(JSON.stringify({ version: 1, ...input })).toString("base64"))}));`).join("\n"));
    const compiler = resolve(import.meta.dir, "../../../..");
    const output = resolve(root, "canary");
    const compile = spawnSync(process.execPath, [resolve(compiler, "cli.ts"), "compile", resolve(root, "main.ts"), "-o", output], { encoding: "utf8", timeout: 120000 });
    expect(compile.status, (compile.stdout + compile.stderr).slice(-5000)).toBe(0);
    const run = spawnSync(output, [], { encoding: "utf8", timeout: 30000 });
    expect(run.status, run.stderr).toBe(0);
    const values = run.stdout.trim().split("\n").map(line => JSON.parse(Buffer.from(line, "base64").toString("utf8")));
    expect(values).toEqual([
      { ok: true, value: "Olá 👋\u0000世界" }, { ok: true, value: 42 }, { ok: true, value: false },
      { ok: false, error: "Native operation failed" }, { ok: false, error: "Native operation failed" },
      { ok: true, value: large }, { ok: true, value: null }, { ok: false, error: "Native operation failed" },
    ]);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 150000);
