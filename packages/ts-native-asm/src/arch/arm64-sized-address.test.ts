import { expect, test } from "bun:test";
import { createArm64Backend } from "./arm64.ts";

const arm = createArm64Backend({ platform: "android", format: "elf", artifactMode: "shared" });

function access(bytes: 1 | 2 | 4 | 8, offset: number, signed: boolean) {
  const lines: string[] = [];
  const temp = () => { throw Error("Sized memory accesses must not borrow a value register"); };
  arm.loadFromRegSized(lines, "x9", "x10", offset, bytes, signed, temp);
  arm.storeToRegSized(lines, "x10", offset, "x9", bytes, temp);
  return lines;
}

interface Width {
  bytes: 1 | 2 | 4 | 8;
  unsigned: string;
  signed: string;
  store: string;
}

const widths: Width[] = [
  { bytes: 1, unsigned: "ldrb w9", signed: "ldrsb x9", store: "strb w9" },
  { bytes: 2, unsigned: "ldrh w9", signed: "ldrsh x9", store: "strh w9" },
  { bytes: 4, unsigned: "ldr w9", signed: "ldrsw x9", store: "str w9" },
  { bytes: 8, unsigned: "ldr x9", signed: "ldr x9", store: "str x9" },
];

for (const width of widths) {
  const { bytes, store } = width;
  for (const signed of [true, false]) {
    const load = signed ? width.signed : width.unsigned;
    test(`ARM64 ${load} and ${store} encode scaled byte offsets through imm12`, () => {
      expect(access(bytes, 0, signed)).toEqual([`${load}, [x10]`, `${store}, [x10]`]);
      for (const n of [bytes, 17 * bytes, 4095 * bytes]) {
        expect(access(bytes, n, signed)).toEqual([`${load}, [x10, #${n}]`, `${store}, [x10, #${n}]`]);
      }
    });

    test(`ARM64 ${load} and ${store} preserve byte offsets and lane for imm9`, () => {
      for (const n of bytes === 1 ? [-256, -1] : [-256, -1, 1, 255]) {
        expect(access(bytes, n, signed)).toEqual([
          `${load.replace("ldr", "ldur")}, [x10, #${n}]`,
          `${store.replace("str", "stur")}, [x10, #${n}]`,
        ]);
      }
    });

    test(`ARM64 ${load} and ${store} keep the fallback outside both immediate ranges`, () => {
      for (const n of [-257, 4096 * bytes, 4097]) {
        const lines = access(bytes, n, signed);
        expect(lines).toContain(`${load}, [x16]`);
        expect(lines).toContain(`${store}, [x16]`);
      }
    });
  }
}

test("ARM64 sized accesses preserve the SP path and permit a destination alias", () => {
  const lines: string[] = [];
  const temp = () => { throw Error("Unexpected temporary"); };
  arm.loadFromRegSized(lines, "x9", "sp", 8, 8, false, temp);
  arm.storeToRegSized(lines, "sp", -8, "x9", 8, temp);
  arm.loadFromRegSized(lines, "x9", "x9", 8, 8, false, temp);
  expect(lines).toEqual([
    "add x16, sp, #8", "ldr x9, [x16]",
    "sub x16, sp, #8", "str x9, [x16]",
    "ldr x9, [x9, #8]",
  ]);
});
