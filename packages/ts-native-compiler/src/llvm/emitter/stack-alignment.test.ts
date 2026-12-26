// See `./README.md` for maintenance contracts and parity rules.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

/**
 * Calls of an x86-64 program made with the stack off its 16 bytes, as `function: call`. The C library keeps vectors on
 * the stack and faults there; the crash shows on Linux and Android, not on a Mac.
 */
function misalignedCalls(assembly: string): string[] {
  const lines = assembly.split("\n").map((line) => line.trim()), labels = new Map<string, number>();
  lines.forEach((line, i) => { if (line.endsWith(":")) labels.set(line.slice(0, -1), i); });
  const starts = new Set<string>();
  for (const line of lines) {
    const name = /^(?:call|\.globl)\s+([^*\s]+)/.exec(line)?.[1];
    if (name !== undefined && labels.has(name)) starts.add(name);
  }
  const found: string[] = [];
  for (const name of starts) {
    // Bytes below the last boundary: the call itself left 8.
    const todo: { at: number; depth: number; frame: number }[] = [{ at: labels.get(name)! + 1, depth: name === "_start" ? 0 : 8, frame: 0 }], seen = new Set<number>();
    while (todo.length > 0) {
      let { at, depth, frame } = todo.pop()!;
      for (; at < lines.length && !seen.has(at); at++) {
        seen.add(at);
        const line = lines[at]!, [, op = "", operands = ""] = /^(\w+)\s*(.*)$/.exec(line) ?? [];
        if (line === "" || line.endsWith(":")) continue;
        if (line.startsWith(".")) break; // data
        const moved = /^\$(\d+), %rsp$/.exec(operands)?.[1];
        if (op === "pushq") depth += 8;
        else if (op === "popq") depth -= 8;
        else if (op === "subq" && moved !== undefined) depth += Number(moved);
        else if (op === "addq" && moved !== undefined) depth -= Number(moved);
        else if (op === "andq" && operands === "$-16, %rsp") depth = 0;
        else if (op === "leaq" && operands.endsWith("(%rsp), %rsp")) depth -= Number.parseInt(operands, 10);
        else if (operands === "%rsp, %rbp") frame = depth;
        else if (operands === "%rbp, %rsp") depth = frame;
        else if (op === "leave") depth = frame - 8;
        else if (op === "call" && depth % 16 !== 0) found.push(`${name}: ${line}`);
        else if (/^j/.test(op)) {
          const to = labels.get(operands);
          if (to !== undefined) todo.push({ at: to, depth, frame });
        }
        if (op === "jmp" || op === "ret" || op === "ud2" || op === "syscall") break;
      }
    }
  }
  return found;
}

test("every call of an x86-64 program finds the stack aligned", () => {
  const dir = mkdtempSync(join(tmpdir(), "stack-alignment-"));
  try {
    const entry = join(dir, "case.ts");
    writeFileSync(entry, `
      import { console } from "native:console";
      import "native:string";
      class Counter { total = 0; add(by: number): Counter { this.total += by; return this; } }
      function label(name: string, n: number): string { return "a" + name + n + (n * 0.5) + "z" + String(n + 1); }
      const list = [3, 1, 2], counter = new Counter();
      for (const n of list) counter.add(n).add(n * 0.25);
      try { if (list.length > 5) throw new Error("no" + list.length); } catch (error) { console.log("caught"); }
      console.log(label("b", counter.total), list.map((n) => "x" + n).join("-"), Math.max(...list));
    `);
    for (const optLevel of ["O0", "O2"] as const) {
      const { assembly } = compileToAssembly({ entry, arch: "x86_64", platform: "linux", format: "elf", optLevel });
      expect(assembly.length).toBeGreaterThan(1000);
      expect(misalignedCalls(assembly)).toEqual([]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
