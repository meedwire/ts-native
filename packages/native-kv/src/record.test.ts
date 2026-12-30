import { describe, expect, test } from "bun:test";
import { crc32 as zlib } from "node:zlib";
import { crc32 } from "./crc.ts";
import { BYTES, CLEAR, FLAG, HEAD_SIZE, NUMBER, REMOVED, TEXT, keySizeAt, kindAt, recordEnd, writeRecord } from "./record.ts";

const bytes = (...list: number[]) => new Uint8Array(list);
function record(kind: number, key: Uint8Array, value: Uint8Array): Uint8Array {
  const made = new Uint8Array(HEAD_SIZE + key.length + value.length);
  writeRecord(made, 0, kind, key, value);
  return made;
}

describe("a record", () => {
  test("is checked by the CRC-32 of zlib", () => {
    const some = new TextEncoder().encode("xx123456789");
    expect(crc32(some, 2, some.length)).toBe(0xcbf43926);
    const made = record(TEXT, bytes(97), bytes(98, 99));
    expect(new DataView(made.buffer).getUint32(0, true)).toBe(zlib(made.subarray(4)));
  });

  test("is read back, and not when it is cut or changed anywhere", () => {
    const made = record(BYTES, bytes(1, 2, 3), bytes(4, 5));
    const end = recordEnd(made, 0), value = HEAD_SIZE + keySizeAt(made, 0);
    expect([kindAt(made, 0), [...made.subarray(HEAD_SIZE, value)], [...made.subarray(value, end)], end]).toEqual([BYTES, [1, 2, 3], [4, 5], made.length]);
    for (let cut = 0; cut < made.length; cut++) expect(recordEnd(made.subarray(0, cut), 0)).toBe(-1);
    for (let at = 0; at < made.length; at++) {
      const changed = made.slice();
      changed[at] = (changed[at] ?? 0) ^ 0x10;
      expect(recordEnd(changed, 0)).toBe(-1);
    }
  });

  test("of an unknown kind, or with sizes that its kind does not take, is refused though its check is right", () => {
    const none = bytes(), key = bytes(97);
    for (const [kind, name, value] of [[7, key, none], [CLEAR, key, none], [REMOVED, key, bytes(1)], [NUMBER, key, bytes(1)], [FLAG, key, bytes(1, 0)], [TEXT, none, none]] as const) {
      expect(recordEnd(record(kind, name, value), 0)).toBe(-1);
    }
    expect(recordEnd(record(CLEAR, none, none), 0)).toBe(HEAD_SIZE);
    expect(kindAt(record(CLEAR, none, none), 0)).toBe(CLEAR);
  });
});
