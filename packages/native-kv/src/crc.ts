// CRC-32, the one of zlib, over a part of an array. This one is the plain code, for a system with no `crc.<system>.ts` (and for Bun):
// where the system already has it, the compiler takes that file, which is about a hundred times faster.

const table = (): number[] => {
  const made: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    made.push(c >>> 0);
  }
  return made;
};

const TABLE: readonly number[] = table();

export function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = -1;
  for (let at = start; at < end; at++) crc = (crc >>> 8) ^ (TABLE[(crc ^ (bytes[at] ?? 0)) & 255] ?? 0);
  return (crc ^ -1) >>> 0;
}
