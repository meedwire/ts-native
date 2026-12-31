// The tables of a font, out of the file they came in: TTF, WOFF (each table deflated) or WOFF2 (all of them in one brotli, with the outlines written
// in a shorter way: https://www.w3.org/TR/WOFF2/). What comes out is a TTF for `readTtf`, that asks for neither checksums nor hinting: those are not made.
import { brotliDecompressSync, inflateSync } from "node:zlib";

type Table = { tag: string; bytes: Uint8Array };
const TTF = 0x00010000, TRUE = 0x74727565, OTTO = 0x4f54544f, COLLECTION = 0x74746366, WOFF = 0x774f4646, WOFF2 = 0x774f4632;

const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const tagOf = (code: number): string => String.fromCharCode(code >>> 24, (code >> 16) & 255, (code >> 8) & 255, code & 255);

/** NAME: of the file, for who reads the error. */
export function openFont(bytes: Uint8Array, name: string): Uint8Array {
  const kind = bytes.byteLength < 12 ? 0 : viewOf(bytes).getUint32(0), curves = "its letters are in cubic curves (CFF), which are not read: use the TTF of the same font";
  if (kind === OTTO) throw new Error(`${name}: ${curves}`);
  if (kind === COLLECTION) throw new Error(`${name}: it is a collection of fonts: use the file of one`);
  if (kind === TTF || kind === TRUE) return bytes;
  if (kind !== WOFF && kind !== WOFF2) throw new Error(`${name}: it is not a TTF, WOFF or WOFF2 font`);
  let tables: Table[];
  try { tables = kind === WOFF ? woffTables(bytes) : woff2Tables(bytes); } catch (error) { throw new Error(`${name}: the file is broken (${error instanceof Error ? error.message : String(error)})`); }
  if (!tables.some((table) => table.tag === "glyf")) throw new Error(`${name}: ${curves}`);
  return joined(tables);
}

function joined(tables: Table[]): Uint8Array {
  const start = 12 + tables.length * 16, out = new Uint8Array(tables.reduce((size, table) => size + (table.bytes.byteLength + 3 & ~3), start)), view = viewOf(out);
  view.setUint32(0, TTF);
  view.setUint16(4, tables.length);
  let top = start;
  tables.forEach(({ tag, bytes }, i) => {
    for (let k = 0; k < 4; k++) out[12 + i * 16 + k] = tag.charCodeAt(k);
    view.setUint32(12 + i * 16 + 8, top);
    view.setUint32(12 + i * 16 + 12, bytes.byteLength);
    out.set(bytes, top);
    top += bytes.byteLength + 3 & ~3;
  });
  return out;
}

function woffTables(bytes: Uint8Array): Table[] {
  const view = viewOf(bytes);
  return Array.from({ length: view.getUint16(12) }, (_, i) => {
    const at = 44 + i * 20, from = view.getUint32(at + 4), packed = bytes.subarray(from, from + view.getUint32(at + 8)), size = view.getUint32(at + 12);
    return { tag: tagOf(view.getUint32(at)), bytes: packed.byteLength < size ? new Uint8Array(inflateSync(packed)) : packed };
  });
}

// The bytes one after the other, with the two ways WOFF2 has to write a number in fewer of them.
class Reader {
  at = 0;
  private readonly view: DataView;
  constructor(private readonly bytes: Uint8Array) { this.view = viewOf(bytes); }
  u8(): number { this.at += 1; return this.view.getUint8(this.at - 1); }
  u16(): number { this.at += 2; return this.view.getUint16(this.at - 2); }
  i16(): number { this.at += 2; return this.view.getInt16(this.at - 2); }
  u32(): number { this.at += 4; return this.view.getUint32(this.at - 4); }
  take(size: number): Uint8Array { this.at += size; return this.bytes.subarray(this.at - size, this.at); }
  base128(): number {
    let value = 0;
    for (let i = 0; i < 5; i++) { const byte = this.u8(); value = value * 128 + (byte & 127); if (byte < 128) return value; }
    throw new Error("a length that does not end");
  }
  short(): number {
    const code = this.u8();
    return code === 253 ? this.u16() : code === 254 ? this.u8() + 506 : code === 255 ? this.u8() + 253 : code;
  }
}

const TAGS = "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill";
function woff2Tables(bytes: Uint8Array): Table[] {
  const view = viewOf(bytes), directory = new Reader(bytes), entries: { tag: string; size: number; changed: boolean }[] = [];
  if (view.getUint32(4) === COLLECTION) throw new Error("it is a collection of fonts");
  directory.at = 48;
  for (let i = 0; i < view.getUint16(12); i++) {
    const flags = directory.u8(), known = flags & 63, tag = known === 63 ? tagOf(directory.u32()) : TAGS.slice(known * 5, known * 5 + 4), version = flags >> 6, length = directory.base128();
    // For the outlines 0 is the short way and 3 the one of a TTF; for any other table 0 is the one of a TTF.
    const changed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
    entries.push({ tag, changed, size: changed ? directory.base128() : length });
  }
  const all = new Reader(new Uint8Array(brotliDecompressSync(bytes.subarray(directory.at, directory.at + view.getUint32(20))))), tables: Table[] = [], short = new Map<string, Uint8Array>();
  for (const { tag, changed, size } of entries) {
    const data = all.take(size);
    if (changed) short.set(tag, data);
    else tables.push({ tag, bytes: data });
  }
  const outlines = short.get("glyf"), advances = short.get("hmtx"), find = (tag: string): Uint8Array => {
    const table = tables.find((one) => one.tag === tag);
    if (table === undefined) throw new Error(`no ${tag}`);
    return table.bytes;
  };
  if (outlines !== undefined) {
    const { glyf, loca } = longOutlines(outlines), head = find("head").slice();
    viewOf(head).setInt16(50, 1);
    tables.splice(tables.findIndex((table) => table.tag === "head"), 1, { tag: "head", bytes: head }, { tag: "glyf", bytes: glyf }, { tag: "loca", bytes: loca });
  }
  // Without the space at the left of each letter, that nobody reads: it is in the outline.
  if (advances !== undefined) {
    const count = viewOf(find("hhea")).getUint16(34), glyphs = viewOf(find("maxp")).getUint16(4), read = new Reader(advances), hmtx = new Uint8Array(count * 4 + (glyphs - count) * 2);
    read.u8();
    for (let i = 0; i < count; i++) viewOf(hmtx).setUint16(i * 4, read.u16());
    tables.push({ tag: "hmtx", bytes: hmtx });
  }
  return tables;
}

// The outlines as in a TTF, with every point in two numbers of two bytes, and where each letter starts, in four.
function longOutlines(table: Uint8Array): { glyf: Uint8Array; loca: Uint8Array } {
  const head = new Reader(table);
  head.at = 4;
  const glyphs = head.u16();
  head.u16();
  const sizes = Array.from({ length: 7 }, () => head.u32()), [contours, counts, flags, points, parts] = sizes.map((size) => new Reader(head.take(size))) as [Reader, Reader, Reader, Reader, Reader];
  const out: number[] = [], loca = new Uint8Array((glyphs + 1) * 4), two = (value: number): void => { out.push((value >> 8) & 255, value & 255); };
  for (let g = 0; g < glyphs; g++) {
    const count = contours.i16();
    if (count !== 0) { two(count); for (let i = 0; i < 4; i++) two(0); }
    if (count > 0) {
      let total = 0;
      for (let i = 0; i < count; i++) { total += counts.short(); two(total - 1); }
      const on: number[] = [], x: number[] = [], y: number[] = [];
      for (let i = 0; i < total; i++) { const flag = flags.u8(), [dx, dy] = step(points, flag & 127); on.push(flag < 128 ? 1 : 0); x.push(dx); y.push(dy); }
      // The hinting is left where it is: a letter has none.
      points.short();
      two(0);
      out.push(...on);
      x.forEach(two);
      y.forEach(two);
    } else if (count < 0) {
      let more = true, hinted = false;
      while (more) {
        const kind = parts.u16(), size = 2 + ((kind & 1) !== 0 ? 4 : 2) + ((kind & 8) !== 0 ? 2 : (kind & 64) !== 0 ? 4 : (kind & 128) !== 0 ? 8 : 0);
        two(kind & ~256);
        out.push(...parts.take(size));
        more = (kind & 32) !== 0;
        hinted ||= (kind & 256) !== 0;
      }
      if (hinted) points.short();
    }
    if (out.length % 2 === 1) out.push(0);
    viewOf(loca).setUint32((g + 1) * 4, out.length);
  }
  return { glyf: Uint8Array.from(out), loca };
}
// How far a point is from the one before: the flag says how many bytes have it and what to add to them (WOFF2 5.2, table 2).
function step(read: Reader, flag: number): [number, number] {
  const signed = (bit: number, value: number): number => (bit & 1) !== 0 ? value : -value, a = read.u8();
  if (flag < 10) return [0, signed(flag, ((flag & 14) << 7) + a)];
  if (flag < 20) return [signed(flag, ((flag - 10 & 14) << 7) + a), 0];
  if (flag < 84) { const base = flag - 20; return [signed(flag, 1 + (base & 48) + (a >> 4)), signed(flag >> 1, 1 + ((base & 12) << 2) + (a & 15))]; }
  const b = read.u8();
  if (flag < 120) { const base = flag - 84; return [signed(flag, 1 + (Math.floor(base / 12) << 8) + a), signed(flag >> 1, 1 + (base % 12 >> 2 << 8) + b)]; }
  const c = read.u8();
  if (flag < 124) return [signed(flag, (a << 4) + (b >> 4)), signed(flag >> 1, ((b & 15) << 8) + c)];
  return [signed(flag, (a << 8) + b), signed(flag >> 1, (c << 8) + read.u8())];
}
