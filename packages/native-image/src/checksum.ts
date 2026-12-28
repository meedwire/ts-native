// CRC-32 (PNG chunks) and Adler-32 (zlib streams).

const crcTable = (): number[] => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    table.push(c >>> 0);
  }
  return table;
};

const CRC: readonly number[] = crcTable();

export function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = -1;
  for (let at = start; at < end; at++) crc = (crc >>> 8) ^ (CRC[(crc ^ (bytes[at] ?? 0)) & 255] ?? 0);
  return (crc ^ -1) >>> 0;
}

export function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0, at = 0;
  const length = bytes.length;
  while (at < length) {
    // 3800 bytes keep both sums inside 31 bits, so the remainder is taken once per run.
    const end = Math.min(length, at + 3800);
    for (; at < end; at++) {
      a = (a + (bytes[at] ?? 0)) | 0;
      b = (b + a) | 0;
    }
    a = a % 65521;
    b = b % 65521;
  }
  return ((b << 16) | a) >>> 0;
}
