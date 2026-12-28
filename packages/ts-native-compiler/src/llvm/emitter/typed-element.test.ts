// See `./README.md` for maintenance contracts and parity rules.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Canario de custo do acesso a elemento de array tipado inteiro (KNOWN_ISSUES §560): a funcao do programa tem de
// sair com o acesso em linha (`typed-element.ts`), sem depender de rodar nem de medir tempo.

const ROOT = resolve(import.meta.dir, "../../../../..");

const SOURCE = `
import { console } from "native:console";
import { Buffer } from "native:buffer";
function bytes(a: Uint8Array, i: number): number { a[i] = i; return a[i] ?? 0; }
function words(a: Int32Array, i: number): number { a[i] += 2; a[i]++; return a[i] ?? 0; }
function buffers(a: Buffer, i: number): number { return a[i] ?? 0; }
function clamped(a: Uint8ClampedArray, i: number, v: number): void { a[i] = v; }
function mixed(a: Uint8Array | Int8Array, i: number): number { return a[i] ?? 0; }
function signed(a: Int8Array, b: Int16Array): void { a[0] = a[1] ?? 0; b[0] = b[1] ?? 0; }
function unsigned(a: Uint16Array, b: Uint32Array): void { a[0] = a[1] ?? 0; b[0] = b[1] ?? 0; }
function floats(a: Float64Array, i: number): number { return a[i] ?? 0; }
console.log(bytes(new Uint8Array(4), 1), words(new Int32Array(4), 1), buffers(Buffer.alloc(4), 1));
const c = new Uint8ClampedArray(4);
clamped(c, 1, 300);
const small = new Int8Array(4);
signed(small, new Int16Array(4));
unsigned(new Uint16Array(4), new Uint32Array(4));
console.log(c[1], mixed(small, 1), floats(new Float64Array(4), 1));
`;

/** Inline accesses of each function of the program, as `reads/writes`. */
function inlineAccesses(): Map<string, string> {
  const dir = mkdtempSync(join(tmpdir(), "typed-element-"));
  try {
    const source = join(dir, "case.ts");
    writeFileSync(source, SOURCE);
    const out = join(dir, "case.bin");
    const run = Bun.spawnSync(["bun", "run", "cli.ts", "compile", source, "-o", out], { cwd: ROOT });
    expect(run.stderr.toString()).toBe("");
    const counts = new Map<string, [number, number]>();
    let current: [number, number] | undefined;
    for (const line of readFileSync(`${out}.s`, "utf8").split("\n")) {
      const label = /^\s*(?:\.globl\s+)?(__ntsc_\w+):?\s*$/.exec(line)?.[1];
      if (label !== undefined) {
        const name = /^__ntsc_fn_(\w+)$/.exec(label)?.[1];
        current = undefined;
        if (name !== undefined) {
          current = counts.get(name) ?? [0, 0];
          counts.set(name, current);
        }
      }
      if (current === undefined) continue;
      if (/^\s*\.L_typed_get_done_\d+:/.test(line)) current[0]++;
      if (/^\s*\.L_typed_set_done_\d+:/.test(line)) current[1]++;
    }
    return new Map([...counts].map(([name, [reads, writes]]) => [name, `${reads}/${writes}`]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("integer typed array elements are read and written in place", () => {
  const found = inlineAccesses();
  expect(found.get("bytes")).toBe("1/1");
  expect(found.get("words")).toBe("3/2");
  expect(found.get("buffers")).toBe("1/0");
  expect(found.get("clamped")).toBe("0/1");
  expect(found.get("signed")).toBe("2/2");
  expect(found.get("unsigned")).toBe("2/2");
  // Two element types, or floats: the call.
  expect(found.get("mixed")).toBe("0/0");
  expect(found.get("floats")).toBe("0/0");
}, 120_000);
