import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cutPatch, openDoors } from "./assembly.ts";
import { IMAGE_MAGIC, imageOf } from "./image.ts";

const runs = process.platform === "darwin" && process.arch === "arm64";
function objectOf(assembly: string): Buffer {
  const folder = mkdtempSync(join(tmpdir(), "ntsc-image-")), source = join(folder, "a.s"), object = join(folder, "a.o");
  try {
    writeFileSync(source, assembly);
    const made = Bun.spawnSync(["clang", "-arch", "arm64", "-x", "assembler", "-c", source, "-o", object]);
    if (made.exitCode !== 0) throw new Error(made.stderr.toString());
    return readFileSync(object);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

/** The image as the loader reads it. */
function tablesOf(image: Buffer) {
  const word = (n: number): number => image.readUInt32LE(n * 4), counts = [5, 6, 7, 8].map(word), wide = [2, 3, 2, 2];
  let at = 10;
  const tables = counts.map((count, n) => Array.from({ length: count }, () => { const row = Array.from({ length: wide[n] ?? 0 }, (_, i) => word(at + i)); at += row.length; return row; }));
  const names = at * 4, name = (from = 0): string => image.toString("utf8", names + from, image.indexOf(0, names + from));
  const [own = [], outside = [], doors = [], seen = []] = tables;
  return {
    code: word(2), whole: word(3), block: image.subarray(image.length - word(4)), own,
    outside: outside.map(([place = 0, from, more = 0]) => ({ place, name: name(from), more })),
    doors: doors.map(([from, into = 0]) => ({ name: name(from), into })), seen: new Map(seen.map(([from, place = 0]) => [name(from), place])),
  };
}
/** Where an `adrp` and the instruction after it go. */
function pairTarget(block: Buffer, at: number): number {
  const adrp = block.readUInt32LE(at), next = block.readUInt32LE(at + 4), pages = (adrp >>> 5 & 0x7ffff) << 2 | adrp >>> 29 & 3;
  const unit = (next & 0x3b000000) === 0x39000000 ? next >>> 30 : 0;
  return ((at >> 12) + pages) * 4096 + ((next >>> 10 & 4095) << unit);
}

test.skipIf(!runs)("code, data and names of the program each have their place", () => {
  const image = imageOf(objectOf(`.section __TEXT,__text
.globl _first
.p2align 2
_first:
  adrp x0, _words@PAGE
  ldr x0, [x0, _words@PAGEOFF]
  adrp x1, _theirs@GOTPAGE
  ldr x1, [x1, _theirs@GOTPAGEOFF]
  bl _second
  bl _malloc
  ret
_second:
  adrp x2, _empty@PAGE
  add x2, x2, _empty@PAGEOFF
  ret
.section __DATA,__data
.p2align 3
_words:
  .quad 7
  .quad _second
  .quad _theirs+24
.section __DATA,__bss
.p2align 3
_empty:
  .space 40000
.section __DATA,__ntsc_doors
.p2align 3
  .quad _door
  .quad _second
`)), { code, whole, block, own, outside, doors, seen } = tablesOf(image);
  expect(image.readUInt32LE(0)).toBe(IMAGE_MAGIC);
  expect([code % 16384, whole % 16384]).toEqual([0, 0]);
  const first = seen.get("first") ?? -1, second = doors[0]?.into ?? -1, words = pairTarget(block, first);
  expect([...seen.keys()]).toEqual(["first"]);
  expect(doors.map((one) => one.name)).toEqual(["door"]);
  expect(second).toBe(first + 28);
  // The word that the load goes to, in the pages of the data.
  expect(words).toBeGreaterThanOrEqual(code);
  expect(block.readBigUInt64LE(words)).toBe(7n);
  expect(own).toContainEqual([words + 8, second]);
  expect(outside).toContainEqual({ place: words + 16, name: "theirs", more: 24 });
  expect(outside).toContainEqual({ place: pairTarget(block, first + 8), name: "theirs", more: 0 });
  expect(first + 16 + ((block.readUInt32LE(first + 16) & 0x3ffffff) << 2)).toBe(second);
  // What is outside goes through a jump, which reads the address from the table.
  const jump = first + 20 + ((block.readUInt32LE(first + 20) & 0x3ffffff) << 2);
  expect(outside).toContainEqual({ place: pairTarget(block, jump), name: "malloc", more: 0 });
  // The memory that begins as zero is not in what goes to the program.
  const empty = pairTarget(block, second);
  expect(empty).toBeGreaterThanOrEqual(block.length);
  expect(empty + 40000).toBeLessThanOrEqual(whole);
});

test.skipIf(!runs)("a form that it does not know is an error, and not wrong code", () => {
  expect(() => imageOf(objectOf(".section __TEXT,__text\n_a:\n  adrp x0, _theirs@PAGE\n  ret\n"))).toThrow('"_theirs" is not in the patch');
  expect(() => imageOf(objectOf(".section __DATA,__mod_init_func,mod_init_funcs\n.p2align 3\n  .quad _a\n"))).toThrow("runs when it is loaded");
  expect(() => imageOf(objectOf(".section __TEXT,__text\n_a:\n  adrp x0, _t@TLVPPAGE\n  ret\n"))).toThrow("kind");
  expect(() => imageOf(Buffer.alloc(64))).toThrow("arm64");
});

test.skipIf(!runs)("the patch of a function has its door and nothing that runs by itself", () => {
  const program = ".section __TEXT,__text\n_f:\n  mov x0, #1\n  ret\n.section __DATA,__bss\n_ntsc_gc_roots_end:\n  .space 8\n";
  const { doors } = openDoors(program, new Set(["_f"]), "arm64-macho");
  const patch = cutPatch(program.replace("#1", "#2"), { target: "arm64-macho", defined: new Set(["_f"]), needed: new Set(), doors, changed: new Set(["_f"]), fresh: new Set(), pool: new Map(), poolUsed: 0, id: 1 });
  expect(patch.asm).not.toContain("mod_init");
  expect(tablesOf(imageOf(objectOf(patch.asm))).doors).toEqual([{ name: "__ntsc_door__f".slice(1), into: 0 }]);
});
