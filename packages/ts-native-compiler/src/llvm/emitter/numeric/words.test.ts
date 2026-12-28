// See `../README.md` for maintenance contracts and parity rules.
// Functions of raw modules give the same words with their values in registers and with everything on the frame.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../../index.ts";
import { HOST_ARM64, instructions, sameWithAndWithout } from "./with-and-without.ts";

// Each test compiles its program twice.
setDefaultTimeout(180_000);

/** Calls `sweep(area)` of the raw module and prints the first words it leaves there, in halves. */
function program(words: number): string {
  return `
import "native:string";
import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
import { sweep } from "./kernel";
const zeroed = foreign.lib("c").fn<(count: usize, size: usize) => ptr>("calloc");
const area = zeroed(65536, 1), run = foreign.indirect<(area: ptr) => void>();
run(foreign.addressOf(sweep), area);
for (let i = 0; i < ${words}; i++) console.log(String(i) + " " + String(mem.readU32(area, i * 8 + 4)) + " " + String(mem.readU32(area, i * 8)));
`;
}
const HEAD = `import { abi, foreign, type i32, type isize, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";
`;

const BINARY = ["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>", ">>>", "<", "<=", ">", ">=", "===", "!==", "&&", "||"];
const CONSTANTS = [0, 1, 2, 7, 8, 63, 255, 256, 4095, 4096, 4097, 65535, 1048576, 4294967295, 281474976710656];
const SIGNED = ["<", "<=", ">", ">=", "===", "!=="];

describe.if(HOST_ARM64)("words in registers", () => {
  test("every operator, over words of both signs and with constants on either side", () => {
    // One function per operator and form; each folds its results into one word.
    const forms: string[] = [], calls: string[] = [];
    const form = (params: string, expression: string): void => {
      const name = `f${forms.length}`;
      calls.push(`  mem.writeUsize(area, ${forms.length * 8}, fold${params}(area, ${forms.length}));`);
      forms.push(`function ${name}(a: ${params}, b: ${params}): ${params} { return ${expression}; }`);
    };
    for (const op of BINARY) {
      const safe = op === "/" || op === "%" ? "(b | 1)" : "b", shift = op.startsWith("<<") || op.startsWith(">>");
      const value = (text: string): string => (["<", "<=", ">", ">=", "===", "!=="].includes(op) ? `(${text} ? 5 : 3)` : text);
      form("number", value(`a ${op} ${safe}`));
      for (const c of CONSTANTS) {
        if (!(shift && c > 63) && !((op === "/" || op === "%") && c === 0)) form("number", value(`a ${op} ${c}`));
        // TypeScript refuses a condition it knows beforehand.
        if (op !== "&&" && op !== "||") form("number", value(`${c} ${op} ${safe}`));
      }
    }
    for (const op of SIGNED) for (const right of ["b", "0", "-1", "7", "-5000"]) form("isize", `(a ${op} ${right} ? 5 : 3)`);
    for (const text of ["~a", "-a", "(a & 8) === 0 ? a : b", "(a & 12) !== 0 ? 1 : 0", "!a ? 1 : 2", "a + b * 8", "b * 8 + a", "a - 3 + (b + 5)", "(a + (b << 3)) + 24", "a < b && b < 100 || a === 7 ? 11 : 13", "!(a < b || b === 0) ? a : -b"]) form("number", text);
    const dispatch = (type: string): string => `
function pick${type}(form: number, a: ${type}, b: ${type}): ${type} {
${forms.map((text, i) => (text.includes(`(a: ${type},`) ? `  if (form === ${i}) return f${i}(a, b);` : "")).filter(Boolean).join("\n")}
  return 0;
}
function fold${type}(area: ptr, form: number): number {
  let sum = 17;
  for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) sum = sum * 31 + pick${type}(form, mem.readUsize(area, 32768 + i * 8), mem.readUsize(area, 32768 + j * 8));
  return sum;
}`;
    const kernel = `${HEAD}${forms.join("\n")}${dispatch("number")}${dispatch("isize")}
function put(area: ptr, i: number, v: number): void { mem.writeUsize(area, 32768 + i * 16, v); mem.writeUsize(area, 32768 + i * 16 + 8, 0 - v); }
export function sweep(area: ptr): void {
  put(area, 0, 0); put(area, 1, 1); put(area, 2, 2); put(area, 3, 7); put(area, 4, 8); put(area, 5, 63); put(area, 6, 4095); put(area, 7, 5000);
  put(area, 8, 4294967295); put(area, 9, 4294967296); put(area, 10, 1 << 62); put(area, 11, 1 << 63); put(area, 12, 123456789012345);
${calls.join("\n")}
}
abi.c(sweep);
`;
    const on = sameWithAndWithout(program(forms.length), { kernel });
    expect(new Set(on.output.split("\n").map((line) => line.split(" ").slice(1).join(" "))).size).toBeGreaterThan(forms.length / 4);
  });

  test("memory of every width, constant and computed offsets", () => {
    const kernel = `${HEAD}
function widths(area: ptr, at: number, v: number): number {
  mem.writeU8(area, at, v); mem.writeI8(area, at + 1, v); mem.writeU16(area, at + 2, v); mem.writeI16(area, at + 4, v); mem.writeU32(area, at + 8, v); mem.writeI32(area, at + 12, v); mem.writeUsize(area, at + 16, v);
  let sum = 0;
  for (let i = 0; i < 3; i++) sum = sum * 7 + mem.readU8(area, at + i) + mem.readI8(area, at + i) + mem.readU16(area + at, i * 2) + mem.readI16(area + at + i * 2) + mem.readU32(area + i * 4, at + 8) + mem.readI32(area + at, 8 + (i & 1) * 4) + mem.readUsize(area, at + 16);
  return sum + mem.readU16(area, at + 1) + mem.readU8(area + at - 3 + 5) + mem.readUsize(area + at + 8, 5000 - 4992);
}
export function sweep(area: ptr): void {
  for (let i = 0; i < 6; i++) mem.writeUsize(area, i * 8, widths(area, 20000, (0 - 77777777777) * i + 200));
  mem.fill(area + 64, 7, 24);
  mem.copy(area + 48, area + 65, 9);
}
abi.c(sweep);
`;
    sameWithAndWithout(program(12), { kernel });
  });

  test("control flow, recursion, module words and many live values", () => {
    const values = ["fib(12)", "calls", "find(0)", "find(23)", "find(32)", "grid(60)", "many(1, 2, 3, 4, 5, 6, 7)", "swapped(1, 2, 5)", "rebind(3)", "absolute(5)", "bump(3) * 2 + bump(4)"];
    const kernel = `${HEAD}
const LIMIT = 40;
let calls = 0;
let area = 0;
const absolute = foreign.lib("c").fn<(value: i32) => i32>("abs");
function bump(by: number): number { calls += by; return calls; }
function fib(n: number): number { bump(1); return n < 2 ? n : fib(n - 1) + fib(n - 2); }
function find(from: number): number { for (let i = from; i < LIMIT; i++) { if (i % 9 === 4) return i; if (i > 30) break; } return 1000; }
function early(n: number): void { if (n > 3) { calls += 100; return; } calls += 1; }
function grid(n: number): number {
  let found = 0;
  outer: for (let i = 0; i < n; i++) {
    let j = i;
    while (true) { if (j === 0) continue outer; j -= 1; if ((i * j) % 7 === 3) { found += i * 100 + j; break; } if (found > 100000) break outer; }
    do { found++; j++; if (j === 2) continue; } while (j < 3);
  }
  return found;
}
function many(a: number, b: number, c: number, d: number, e: number, f: number, g: number): number {
  const h = a * b, i = b + c, j = c * d, k = d - e, l = e * f, m = f + g, n = g * a, o = h + i, p = j - k, q = l * m, r = n + o, s = p * q, t = r - s;
  let sum = 0;
  for (let x = 0; x < 5; x++) sum += (h ^ i) + j * k - l + m * n + (o | p) + q - r + s * t + fib(x) + a + b * c + d + e + f + g + x;
  return sum;
}
function swapped(a: number, b: number, depth: number): number { return depth === 0 ? a * 3 + b : swapped(b, a, depth - 1); }
function rebind(n: number): number { let previous = n, next = n + 1; for (let i = 0; i < 6; i++) { const kept = previous; previous = next; next = kept + next; } return previous * 1000 + next; }
export function sweep(to: ptr): void {
  area = to;
  let i = 0;
${values.map((text) => `  mem.writeUsize(area, i * 8, ${text}); i++;`).join("\n")}
  early(3); early(4);
  mem.writeUsize(area, i * 8, calls);
}
abi.c(sweep);
`;
    const on = sameWithAndWithout(program(12), { kernel });
    expect(on.output.split("\n").slice(0, 3)).toEqual(["0 0 144", "1 0 465", "2 0 4"]);
  });

  test("a loop over memory uses neither the frame nor calls", () => {
    const kernel = `${HEAD}
function load(at: ptr, i: number): number { return mem.readU32(at, i * 4); }
export function total(at: ptr, count: number): number { let sum = 0; for (let i = 0; i < count; i++) sum += load(at, i); return sum; }
abi.c(total);
export function sweep(area: ptr): void { mem.writeU32(area, 0, 5); mem.writeU32(area, 4, 6); mem.writeUsize(area, 8, load(area, 0) * 2); }
abi.c(sweep);
`;
    const on = sameWithAndWithout(program(2), { kernel });
    // The entry from C keeps its registers; the body after it is the loop alone.
    const lines = instructions(on.assembly, "_total"), body = lines.slice(lines.lastIndexOf("ret", lines.length - 2) + 1);
    expect(body.length).toBeGreaterThan(4);
    expect(body.length).toBeLessThanOrEqual(12);
    expect(body.filter((line) => /sp|x29|^bl /.test(line))).toEqual([]);
  });
});

test("on Windows a raw function calls the runtime by the names it has there, and the C library in its convention", () => {
  const dir = mkdtempSync(join(tmpdir(), "words-windows-"));
  try {
    const entry = join(dir, "case.ts");
    writeFileSync(entry, `import { console } from "native:console";\nconst list: string[] = [];\nfor (let i = 0; i < 9; i++) list.push("n" + i);\nconsole.log(list.join());\n`);
    const { assembly } = compileToAssembly({ entry, arch: "x86_64", platform: "windows", format: "coff", artifactMode: "shared", optLevel: "O2" });
    const lines = assembly.split("\n").map((line) => line.trim());
    expect(lines).toContain("call _ntsc_gc_page_alloc");
    // What a program asks of the collector through `foreign.lib("c")` is a function of the C side of Windows, in its convention.
    const host = readFileSync(join(import.meta.dir, "../../../runtime/windows/ntsc_runtime.windows.c"), "utf8");
    const forwards = new Set([...host.matchAll(/^GC_FORWARD\d\((\w+)\)/gm)].map((one) => one[1]));
    expect(forwards.size).toBeGreaterThan(0);
    expect(lines.filter((line) => /^call (?:__)?ntsc_/.test(line) && !lines.includes(`${line.slice(5)}:`) && !forwards.has(line.slice(5)))).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
