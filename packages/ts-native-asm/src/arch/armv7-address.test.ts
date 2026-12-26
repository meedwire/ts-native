import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createArmv7Backend } from "./armv7.ts";

function section(object: Buffer, name: string): Buffer {
  const headers = object.readUInt32LE(32);
  const entrySize = object.readUInt16LE(46);
  const count = object.readUInt16LE(48);
  const namesHeader = headers + entrySize * object.readUInt16LE(50);
  const names = object.subarray(object.readUInt32LE(namesHeader + 16),
    object.readUInt32LE(namesHeader + 16) + object.readUInt32LE(namesHeader + 20));
  for (let index = 0; index < count; index++) {
    const header = headers + index * entrySize;
    const nameOffset = object.readUInt32LE(header);
    const actual = names.subarray(nameOffset, names.indexOf(0, nameOffset)).toString();
    if (actual === name) {
      const offset = object.readUInt32LE(header + 16);
      return object.subarray(offset, offset + object.readUInt32LE(header + 20));
    }
  }
  throw new Error("Missing ELF section " + name);
}

function assemble(lines: string[]): Buffer {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-armv7-address-"));
  try {
    const assembly = join(directory, "address.s");
    const output = join(directory, "address.o");
    writeFileSync(assembly, ".syntax unified\n.arch armv7-a\n.arm\n.text\n" + lines.join("\n") + "\n");
    const result = Bun.spawnSync(["clang", "--target=armv7-linux-gnueabihf", "-c", assembly, "-o", output]);
    expect(result.exitCode, new TextDecoder().decode(result.stderr)).toBe(0);
    const object = readFileSync(output);
    expect(object.readUInt16LE(18)).toBe(40); // EM_ARM
    return object;
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

for (const distance of [70000, 140000]) {
  for (const direction of ["forward", "backward"] as const) {
    test(`ARMv7 PIC symbol address remains exact ${direction} across ${distance} bytes`, () => {
      const backend = createArmv7Backend({ platform: "linux", format: "elf" });
      const lines: string[] = [];
      if (direction === "backward") lines.push(".Ltarget:", "bx lr", `.space ${distance}`);
      backend.loadGlobalAddress(lines, "r5", ".Ltarget");
      if (direction === "forward") lines.push(`.space ${distance}`, ".Ltarget:", "bx lr");
      const text = section(assemble(lines), ".text");
      const start = direction === "forward" ? 0 : distance + 4;
      const target = direction === "forward" ? distance + 16 : 0;
      // Near literal load, non-S ADD (flags unchanged), then branch past data.
      expect(text.readUInt32LE(start)).toBe(0xe59f5004);
      expect(text.readUInt32LE(start + 4)).toBe(0xe08f5005);
      expect(text.readUInt32LE(start + 8)).toBe(0xea000000);
      expect((text.readInt32LE(start + 12) + start + 4 + 8) >>> 0).toBe(target);
    });
  }
}

test("ARMv7 cross-section addresses use REL32 rather than absolute halfword relocations", () => {
  const backend = createArmv7Backend({ platform: "android", format: "elf", artifactMode: "shared" });
  const lines: string[] = [];
  backend.loadGlobalAddress(lines, "r0", ".Ldata");
  backend.loadMem(lines, "r6", ".Ldata", () => "r5");
  backend.storeMem(lines, ".Ldata", "r4", () => "r5");
  lines.push('.section .data,"aw"', ".Ldata:", ".word 7");
  const object = assemble(lines);
  const relocations = section(object, ".rel.text");
  expect(relocations.length).toBe(3 * 8);
  for (let offset = 0; offset < relocations.length; offset += 8) {
    expect(relocations.readUInt32LE(offset + 4) & 0xff).toBe(3); // R_ARM_REL32
  }
  const text = section(object, ".text");
  expect(text.readUInt32LE(16 + 16)).toBe(0xe5966000); // ldr r6, [r6]
  expect(text.readUInt32LE(16 + 20 + 16)).toBe(0xe58c4000); // str r4, [r12]
});
