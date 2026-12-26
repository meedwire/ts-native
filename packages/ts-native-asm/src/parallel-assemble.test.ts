import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { partitionAssembly } from "./parallel-assemble.ts";

const MACHO = [
  ".section __DATA,__data",
  ".L.str0:",
  "  .asciz \"__ntsc_split_L.str0 .L.str0\"",
  "  .p2align 3",
  ".L_static_0:",
  "  .quad .L.str0",
  "  .quad 7",
  ".section __TEXT,__text",
  ".globl _main",
  "_main:",
  "  stp x29, x30, [sp, #-16]!",
  "  bl _helper",
  "  adrp x1, .L_static_0@PAGE",
  "  add x1, x1, .L_static_0@PAGEOFF",
  "  ldr x1, [x1, #8]",
  "  add x0, x0, x1",
  "  ldp x29, x30, [sp], #16",
  "  ret",
  ".globl _helper",
  "_helper:",
  "  adrp x0, L_lit@PAGE",
  "  ldr d0, [x0, L_lit@PAGEOFF]",
  "  fcvtzs x0, d0",
  "  ret",
  "  .section __TEXT,__literal8,8byte_literals",
  "  .p2align 3",
  "  L_lit:",
  "  .quad 0x4014000000000000",
  "",
].join("\n");

test("dado fica na parte 0; rótulo local usado por outra parte vira global oculto", () => {
  const result = partitionAssembly(MACHO, { format: "macho", parts: 3 })!;
  expect(result).not.toBeNull();
  expect(result.parts.length).toBeGreaterThanOrEqual(2);
  const [data, ...rest] = result.parts;
  expect(data).toContain(".section __DATA,__data");
  expect(rest.join("")).not.toContain("__DATA,__data");
  // .L_static_0 cruza partes (adrp/@PAGEOFF): promovido nos dois lados, com .private_extern.
  expect(data).toMatch(/\.private_extern (__ntsc_split_data_[0-9a-f]{16})\n\1:\n  \.quad \.L\.str0/);
  expect(result.parts.join("")).not.toContain(".L_static_0@");
  // Texto de string nunca é renomeado, mesmo parecendo rótulo.
  expect(data).toContain("\"__ntsc_split_L.str0 .L.str0\"");
  // Literal coalescível: cada parte leva a sua cópia, rótulo local intacto.
  for (const part of result.parts) expect(part).toContain("L_lit:");
});

test("função que cai na seguinte e desvio condicional entre funções ficam na mesma parte", () => {
  const source = [
    ".section __TEXT,__text",
    ".globl _a", "_a:", "  mov x0, #1", // sem ret: cai em _b
    ".globl _b", "_b:", "  cbz x0, L_c_body", "  ret",
    ".globl _c", "_c:", "  mov x0, #2", "  L_c_body:", "  ret",
    ".globl _d", "_d:", "  mov x0, #3", "  ret",
    "",
  ].join("\n");
  const result = partitionAssembly(source, { format: "macho", parts: 4 })!;
  expect(result).not.toBeNull();
  const partOf = (name: string) => result.parts.findIndex((part) => part.includes(`\n${name}:`) || part.startsWith(`${name}:`));
  expect(partOf("_a")).toBe(partOf("_b"));
  expect(partOf("_b")).toBe(partOf("_c"));
  expect(partOf("_d")).not.toBe(partOf("_a"));
});

test("diretiva desconhecida devolve null (o chamador monta o arquivo inteiro)", () => {
  expect(partitionAssembly(".section __TEXT,__text\n.globl _a\n_a:\n.cfi_startproc\nret\n.globl _b\n_b:\nret\n", { format: "macho", parts: 2 })).toBeNull();
  expect(partitionAssembly(".section __TEXT,__text\n_a: ret\n", { format: "macho", parts: 2 })).toBeNull();
});

test("ELF esconde o promovido com .hidden e só .L é rótulo local", () => {
  const source = [
    ".section .data", ".Ldata:", "  .quad 1",
    ".text", ".globl main", "main:", "  adrp x0, .Ldata", "  add x0, x0, :lo12:.Ldata", "  ret",
    ".globl other", "other:", "  mov x0, #0", "  ret", "",
  ].join("\n");
  const result = partitionAssembly(source, { format: "elf", parts: 2 })!;
  expect(result).not.toBeNull();
  expect(result.parts.join("")).toMatch(/\.hidden (__ntsc_split_data_[0-9a-f]{16})\n\1:/);
});

test.skipIf(process.platform !== "darwin" || process.arch !== "arm64")("partes montadas em separado linkam e rodam igual ao arquivo inteiro", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-parallel-asm-"));
  try {
    const program = MACHO.replace(".section __TEXT,__text", ".section __TEXT,__text\n.globl _start\n_start:\n  bl _main\n  movz x16, #1\n  movk x16, #0x200, lsl #16\n  svc #0\n");
    const run = (inputs: string[], name: string): number | null => {
      const link = spawnSync("clang", ["-lSystem", "-nostdlib", "-o", join(dir, name), ...inputs], { encoding: "utf8" });
      expect(link.stderr).toBe("");
      return spawnSync(join(dir, name)).status;
    };
    writeFileSync(join(dir, "whole.s"), program);
    const whole = run([join(dir, "whole.s")], "whole");
    const result = partitionAssembly(program, { format: "macho", parts: 3 })!;
    const objects = result.parts.map((part, index) => {
      writeFileSync(join(dir, `p${index}.s`), part);
      const assembled = spawnSync("clang", ["-c", join(dir, `p${index}.s`), "-o", join(dir, `p${index}.o`)], { encoding: "utf8" });
      expect(assembled.stderr).toBe("");
      return join(dir, `p${index}.o`);
    });
    // main = helper() (5) + campo do dado estático (7)
    expect(whole).toBe(12);
    expect(run(objects, "split")).toBe(whole);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("com raízes, função sem referência sai; quem é citado por dado, alcançado por queda ou com .globl solto fica", () => {
  const source = [
    ".section __DATA,__data", ".globl _table", "_table:", "  .quad _via_data",
    ".globl _orphan_visible",
    ".section __TEXT,__text",
    ".globl _main", "_main:", "  bl _used", "  ret",
    ".globl _used", "_used:", "  mov x0, #1", // cai em _fall
    ".globl _fall", "_fall:", "  ret",
    ".globl _dead", "_dead:", "  bl _dead_callee", "  ret",
    ".globl _dead_callee", "_dead_callee:", "  ret",
    ".globl _via_data", "_via_data:", "  ret",
    "_orphan_visible:", "  ret",
    "",
  ].join("\n");
  const result = partitionAssembly(source, { format: "macho", parts: 2, keepFrom: ["_start", "_main"] })!;
  expect(result).not.toBeNull();
  const all = result.parts.join("");
  for (const kept of ["_main:", "_used:", "_fall:", "_via_data:", "_orphan_visible:"]) expect(all).toContain(kept);
  expect(all).not.toContain("_dead:");
  expect(all).not.toContain("_dead_callee:");
  expect(result.dropped.functions).toBe(2);
  // Sem raízes (biblioteca), nada sai.
  expect(partitionAssembly(source, { format: "macho", parts: 2 })!.parts.join("")).toContain("_dead:");
});

test("diferença de símbolos num dado não atravessa partes", () => {
  const source = [
    ".section __TEXT,__text",
    ".globl _a", "_a:", "  ret",
    ".globl _b", "_b:", "  ret",
    ".section __DATA,__data", "_span:", "  .quad _b - _a", "",
  ].join("\n");
  // _a e _b vão para a parte do dado (0): nenhuma promoção, nada para relocar entre arquivos.
  expect(partitionAssembly(source, { format: "macho", parts: 3 })).toBeNull();
});

test("rótulo sem '_' nem 'L' desliga o atalho da varredura e continua sendo achado", () => {
  const source = [
    ".section __DATA,__data", ".Lp:", "  .quad 1",
    ".section __TEXT,__text",
    ".globl _a", "_a:", "  b.ne .xyz", "  ret",
    ".globl _b", "_b:", "  ret",
    ".globl _c", "_c:", "  .p2align 2", "  .xyz:", "  ret", "",
  ].join("\n");
  const result = partitionAssembly(source, { format: "macho", parts: 3 })!;
  const partOf = (name: string) => result.parts.findIndex((part) => part.includes(`\n${name}:`));
  // `b.ne .xyz` é desvio condicional: _a fica com _c, dono do rótulo.
  expect(partOf("_a")).toBe(partOf("_c"));
});

test("uma parte só com raízes: devolve o .s sem o que nada alcança; sem nada a tirar, null", () => {
  const source = [
    ".section __TEXT,__text",
    ".globl _main", "_main:", "  bl _used", "  ret",
    ".globl _used", "_used:", "  ret",
    ".globl _dead", "_dead:", "  ret", "",
  ].join("\n");
  const result = partitionAssembly(source, { format: "macho", parts: 1, keepFrom: ["_start", "_main"] })!;
  expect(result.parts.length).toBe(1);
  expect(result.parts[0]).toContain("_used:");
  expect(result.parts[0]).not.toContain("_dead:");
  const clean = source.replace(/\.globl _dead\n_dead:\n  ret\n/, "");
  expect(partitionAssembly(clean, { format: "macho", parts: 1, keepFrom: ["_start", "_main"] })).toBeNull();
  expect(partitionAssembly(source, { format: "macho", parts: 1 })).toBeNull();
});

test("sem nenhuma raiz no arquivo, a remoção não tira nada", () => {
  const source = [".section __TEXT,__text", ".globl _a", "_a:", "  ret", ".globl _b", "_b:", "  ret", ""].join("\n");
  expect(partitionAssembly(source, { format: "macho", parts: 1, keepFrom: ["_start", "_main"] })).toBeNull();
  const two = partitionAssembly(source, { format: "macho", parts: 8, keepFrom: ["_start", "_main"] })!;
  expect(two.dropped.functions).toBe(0);
  expect(two.parts.join("")).toContain("_b:");
});

test("tudo num grupo só ainda devolve a parte sem o que nada alcança", () => {
  const source = [
    ".section __TEXT,__text",
    ".globl _main", "_main:", "  mov x0, #0", // cai em _tail
    ".globl _tail", "_tail:", "  ret",
    ".globl _dead", "_dead:", "  b.ne L_x", "  L_x:", "  ret", "",
  ].join("\n");
  // _main cai em _tail; _dead não é alcançado. Com 4 partes pedidas, sobra um grupo vivo.
  const result = partitionAssembly(source, { format: "macho", parts: 4, keepFrom: ["_start", "_main"] })!;
  expect(result.parts.length).toBe(1);
  expect(result.parts[0]).toContain("_tail:");
  expect(result.parts[0]).not.toContain("_dead:");
});

/** Um programa como o emissor o escreve: rótulos numerados pelo programa inteiro. */
function numbered(functions: readonly { readonly name: string; readonly text: string }[]): string {
  let label = 0;
  const data = [".section __DATA,__data"], text = [".section __TEXT,__text"];
  for (const fn of functions) {
    const string = `.L.str${label++}`, value = `.L_static_${label++}`, end = `.L_end_${label++}`;
    data.push(`${string}:`, `  .asciz "${fn.text}"`, `${value}:`, `  .quad ${string}`);
    text.push(`.globl _${fn.name}`, `_${fn.name}:`, `  adrp x0, ${value}@PAGE`, `  add x0, x0, ${value}@PAGEOFF`, `  cbz x0, ${end}`, "  mov x1, #1", `${end}:`, "  ret");
  }
  return [...data, ...text, ""].join("\n");
}
const program = Array.from({ length: 40 }, (_, index) => ({ name: `fn${index}`, text: `text ${index}` }));
const partsOf = (functions: readonly { readonly name: string; readonly text: string }[]): string[] => partitionAssembly(numbered(functions), { format: "macho", parts: 8 })!.parts;

test("mudar uma função muda só a parte dela e o dado, mesmo com todos os rótulos seguintes renumerados", () => {
  const before = partsOf(program);
  expect(before.length).toBe(8);
  const edited = partsOf(program.map((fn, index) => (index === 3 ? { ...fn, text: "outro" } : fn)));
  expect(edited.filter((part) => !before.includes(part)).length).toBe(2);
  const added = partsOf([program[0]!, { name: "nova", text: "nova" }, ...program.slice(1)]);
  expect(added.filter((part) => !before.includes(part)).length).toBe(2);
});

test("dois dados iguais que atravessam partes têm nomes diferentes", () => {
  const all = partsOf(program.map((fn) => ({ ...fn, text: "igual" }))).join("");
  const defined = [...all.matchAll(/^(__ntsc_split_\S+):$/gm)].map((match) => match[1]);
  expect(defined.length).toBe(40);
  expect(new Set(defined).size).toBe(40);
});
