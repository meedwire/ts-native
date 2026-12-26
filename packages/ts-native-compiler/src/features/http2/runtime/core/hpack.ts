/** Bounded HPACK decoder (RFC 7541), nghttp2's deflater (HpackEncoder) and a literal/static-index encoder. */
import "native:string";
import { Bytes } from "../../../tls/runtime/core/bytes";
import { decodeHuffman, encodeHuffman, huffmanEncodedLength } from "./huffman";

export type Header = { name: string; value: string };
/** The default bound of one header list (names, values and 32 bytes per field, RFC 7541 §4.1). */
export const HPACK_MAX_HEADER_BYTES = 32768;
/** The default bound of fields in one header list. */
export const HPACK_MAX_HEADERS = 128;

const HPACK_NAMES: string[] = ["", ":authority", ":method", ":method", ":path", ":path", ":scheme", ":scheme", ":status", ":status", ":status", ":status", ":status", ":status", ":status", "accept-charset", "accept-encoding", "accept-language", "accept-ranges", "accept", "access-control-allow-origin", "age", "allow", "authorization", "cache-control", "content-disposition", "content-encoding", "content-language", "content-length", "content-location", "content-range", "content-type", "cookie", "date", "etag", "expect", "expires", "from", "host", "if-match", "if-modified-since", "if-none-match", "if-range", "if-unmodified-since", "last-modified", "link", "location", "max-forwards", "proxy-authenticate", "proxy-authorization", "range", "referer", "refresh", "retry-after", "server", "set-cookie", "strict-transport-security", "transfer-encoding", "user-agent", "vary", "via", "www-authenticate"];
const HPACK_VALUES: string[] = ["", "", "GET", "POST", "/", "/index.html", "http", "https", "200", "204", "206", "304", "400", "404", "500", "", "gzip, deflate", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""];

/**
 * One decoding context (its dynamic table lives across header blocks).
 * `maxHeaderBytes` and `maxHeaders` bound one header list; past them decode()
 * throws H2_HEADER_LIMIT, or, with `flagLimits`, keeps decoding (the dynamic
 * table must stay in step with the peer's) and sets `exceeded` instead, the
 * fields past the bound dropped. `tableLimit` is the largest table size the
 * peer may ask for (our SETTINGS_HEADER_TABLE_SIZE). After decode(),
 * `neverIndexed` holds the names of the fields sent as never indexed.
 */
export class HpackDecoder {
  entries: Header[];
  size: number;
  capacity: number;
  position: number;
  strings: number;
  maxHeaderBytes: number;
  maxHeaders: number;
  tableLimit: number;
  flagLimits: boolean;
  exceeded: boolean;
  neverIndexed: string[];
  constructor(maxHeaderBytes: number = HPACK_MAX_HEADER_BYTES, maxHeaders: number = HPACK_MAX_HEADERS, tableLimit: number = 4096) {
    this.entries = [];
    this.size = 0;
    this.capacity = tableLimit;
    this.position = 0;
    this.strings = 0;
    this.maxHeaderBytes = maxHeaderBytes;
    this.maxHeaders = maxHeaders;
    this.tableLimit = tableLimit;
    this.flagLimits = false;
    this.exceeded = false;
    this.neverIndexed = [];
  }
  integer(input: Bytes, prefix: number): number {
    if (this.position >= input.length) throw new Error("H2_HPACK_TRUNCATED");
    const mask = (1 << prefix) - 1;
    let value = input.at(this.position++) & mask;
    if (value < mask) return value;
    let factor = 1;
    for (let count = 0; count < 5; count++) {
      if (this.position >= input.length) throw new Error("H2_HPACK_TRUNCATED");
      const octet = input.at(this.position++);
      value = value + (octet & 127) * factor;
      if (value > 2147483647) throw new Error("H2_HPACK_INTEGER_LIMIT");
      if ((octet & 128) === 0) return value;
      factor = factor * 128;
    }
    throw new Error("H2_HPACK_INTEGER_LIMIT");
  }
  text(input: Bytes): string {
    if (this.position >= input.length) throw new Error("H2_HPACK_TRUNCATED");
    const huffman = (input.at(this.position) & 128) !== 0;
    const length = this.integer(input, 7);
    if ((length > this.maxHeaderBytes && !this.flagLimits) || this.position + length > input.length) throw new Error("H2_HPACK_STRING_LIMIT");
    // Flagged, a string past the bound still decodes whole (at most 8/5 of its octets).
    const limit = this.flagLimits ? Math.ceil(length * 8 / 5) : this.maxHeaderBytes;
    const value = huffman ? decodeHuffman(input, this.position, length, limit) : input.ascii(this.position, this.position + length);
    this.position = this.position + length;
    this.strings++;
    return value;
  }
  indexed(index: number): Header {
    if (index < 1) throw new Error("H2_HPACK_INDEX");
    if (index < HPACK_NAMES.length) return { name: HPACK_NAMES[index], value: HPACK_VALUES[index] };
    const dynamic = index - HPACK_NAMES.length;
    if (dynamic >= this.entries.length) throw new Error("H2_HPACK_INDEX");
    return this.entries[dynamic];
  }
  evict(): void {
    while (this.size > this.capacity && this.entries.length > 0) {
      const entry = this.entries[this.entries.length - 1];
      this.size = this.size - entry.name.byteLength - entry.value.byteLength - 32;
      this.entries.length = this.entries.length - 1;
    }
  }
  insert(entry: Header): void {
    const size = entry.name.byteLength + entry.value.byteLength + 32;
    if (size > this.capacity) { this.entries.length = 0; this.size = 0; return; }
    this.entries.push(entry);
    for (let i = this.entries.length - 1; i > 0; i--) this.entries[i] = this.entries[i - 1];
    this.entries[0] = entry;
    this.size = this.size + size;
    this.evict();
  }
  decode(input: Bytes): Header[] {
    this.position = 0;
    this.exceeded = false;
    this.neverIndexed = [];
    let fieldsStarted = false;
    let total = 0;
    const headers: Header[] = [];
    while (this.position < input.length) {
      const octet = input.at(this.position);
      if ((octet & 224) === 32) {
        if (fieldsStarted) throw new Error("H2_HPACK_TABLE_UPDATE_ORDER");
        const capacity = this.integer(input, 5);
        if (capacity > this.tableLimit) throw new Error("H2_HPACK_TABLE_LIMIT");
        this.capacity = capacity;
        this.evict();
        continue;
      }
      fieldsStarted = true;
      let header: Header;
      let never = false;
      if ((octet & 128) !== 0) header = this.indexed(this.integer(input, 7));
      else {
        const incremental = (octet & 64) !== 0;
        never = !incremental && (octet & 16) !== 0;
        const index = this.integer(input, incremental ? 6 : 4);
        const name = index === 0 ? this.text(input) : this.indexed(index).name;
        const value = this.text(input);
        header = { name, value };
        if (incremental) this.insert(header);
      }
      total = total + header.name.byteLength + header.value.byteLength + 32;
      if (total > this.maxHeaderBytes || headers.length >= this.maxHeaders) {
        if (!this.flagLimits) throw new Error("H2_HEADER_LIMIT");
        this.exceeded = true;
        continue;
      }
      if (never) this.neverIndexed.push(header.name);
      headers.push(header);
    }
    return headers;
  }
  close(): void { this.entries.length = 0; this.size = 0; }
}

function hpackEncodeInteger(output: Bytes, value: number, prefix: number, flags: number): void {
  const mask = (1 << prefix) - 1;
  if (value < mask) { output.push(flags | value); return; }
  output.push(flags | mask);
  let remaining = value - mask;
  while (remaining >= 128) { output.push((remaining % 128) | 128); remaining = Math.floor(remaining / 128); }
  output.push(remaining);
}

function hpackEncodeText(output: Bytes, value: string): void {
  hpackEncodeInteger(output, value.byteLength, 7, 0);
  for (let i = 0; i < value.byteLength; i++) output.push(value.byteAt(i));
}

/** A string literal as nghttp2's emit_string writes it: Huffman when that is shorter. */
function hpackEncodeString(output: Bytes, value: string): void {
  const encoded = huffmanEncodedLength(value);
  if (encoded < value.byteLength) {
    hpackEncodeInteger(output, encoded, 7, 128);
    encodeHuffman(output, value);
  } else {
    hpackEncodeText(output, value);
  }
}

const HPACK_WITH_INDEXING = 0;
const HPACK_WITHOUT_INDEXING = 1;
const HPACK_NEVER_INDEXING = 2;
/** RFC 7541 §4.1: an entry's size is its name, its value and 32 bytes. */
const HPACK_ENTRY_OVERHEAD = 32;
/** NGHTTP2_HD_DEFAULT_MAX_BUFFER_SIZE / NGHTTP2_HD_DEFAULT_MAX_DEFLATE_BUFFER_SIZE. */
const HPACK_DEFAULT_TABLE_SIZE = 4096;

/**
 * HPACK encoder with the choices of nghttp2's deflater (nghttp2_hd.c), so a
 * header block is byte for byte the one Node sends: an exact match in the
 * dynamic table (newest first) or the static table is an index; otherwise a
 * literal, indexed into the dynamic table unless the field is one nghttp2
 * keeps out (`:path`, `age`, `content-length`, `etag`, `if-modified-since`,
 * `if-none-match`, `location`, `set-cookie`, or bigger than 3/4 of the table),
 * never indexed for `authorization`, a `cookie` under 20 bytes or a field the
 * caller marks sensitive; a known name is referenced by index (the static
 * table's when the dynamic table has no exact match); strings are Huffman
 * coded when that is shorter. A change of the table size (the peer's
 * SETTINGS_HEADER_TABLE_SIZE) is announced at the start of the next block.
 */
export class HpackEncoder {
  names: string[];
  values: string[];
  /** Bytes the dynamic table holds (nghttp2_hd_deflate_get_dynamic_table_size). */
  size: number;
  /** The table's current limit and the most we ever use (maxDeflateDynamicTableSize). */
  tableLimit: number;
  deflateLimit: number;
  private smallestLimit: number;
  private notifySize: boolean;
  constructor(deflateLimit: number = HPACK_DEFAULT_TABLE_SIZE) {
    this.names = [];
    this.values = [];
    this.size = 0;
    this.deflateLimit = deflateLimit;
    this.smallestLimit = 4294967295;
    // nghttp2_hd_deflate_init2: a limit under the default is announced in the first block.
    this.notifySize = deflateLimit < HPACK_DEFAULT_TABLE_SIZE;
    this.tableLimit = deflateLimit < HPACK_DEFAULT_TABLE_SIZE ? deflateLimit : HPACK_DEFAULT_TABLE_SIZE;
  }

  /** nghttp2_hd_deflate_change_table_size: the peer's SETTINGS_HEADER_TABLE_SIZE. */
  changeTableSize(settingsLimit: number): void {
    const next = settingsLimit < this.deflateLimit ? settingsLimit : this.deflateLimit;
    this.tableLimit = next;
    if (next < this.smallestLimit) this.smallestLimit = next;
    this.notifySize = true;
    this.evictTo(this.tableLimit);
  }

  private evictTo(limit: number): void {
    while (this.size > limit && this.names.length > 0) {
      const last = this.names.length - 1;
      this.size -= this.names[last].byteLength + this.values[last].byteLength + HPACK_ENTRY_OVERHEAD;
      this.names.length = last;
      this.values.length = last;
    }
  }

  private insert(name: string, value: string): void {
    const room = name.byteLength + value.byteLength + HPACK_ENTRY_OVERHEAD;
    this.evictTo(this.tableLimit - room < 0 ? 0 : this.tableLimit - room);
    if (room > this.tableLimit) return;
    this.names.unshift(name);
    this.values.unshift(value);
    this.size += room;
  }

  encode(headers: Header[], neverIndexed: boolean[] | null): Bytes {
    const output = new Bytes();
    if (this.notifySize) {
      this.notifySize = false;
      if (this.tableLimit > this.smallestLimit) hpackEncodeInteger(output, this.smallestLimit, 5, 32);
      hpackEncodeInteger(output, this.tableLimit, 5, 32);
      this.smallestLimit = 4294967295;
    }
    for (let i = 0; i < headers.length; i++) {
      const name = headers[i].name;
      const value = headers[i].value;
      let staticName = 0;
      for (let index = 1; index < HPACK_NAMES.length; index++) {
        if (HPACK_NAMES[index] === name) { staticName = index; break; }
      }
      let mode = HPACK_WITH_INDEXING;
      if (name === "authorization" || name === "cookie" && value.byteLength < 20 || neverIndexed !== null && neverIndexed[i]) {
        mode = HPACK_NEVER_INDEXING;
      } else if (name === ":path" || name === "age" || name === "content-length" || name === "etag" ||
        name === "if-modified-since" || name === "if-none-match" || name === "location" || name === "set-cookie" ||
        name.byteLength + value.byteLength + HPACK_ENTRY_OVERHEAD > Math.floor(this.tableLimit * 3 / 4)) {
        mode = HPACK_WITHOUT_INDEXING;
      }
      // search_hd_table: the newest dynamic entry of the name, or its newest exact match.
      let index = 0;
      let exact = false;
      for (let entry = 0; entry < this.names.length; entry++) {
        if (this.names[entry] !== name) continue;
        if (index === 0) {
          index = HPACK_NAMES.length + entry;
          if (mode === HPACK_NEVER_INDEXING) break;
        }
        if (this.values[entry] === value) { index = HPACK_NAMES.length + entry; exact = true; break; }
      }
      if (!exact && staticName > 0) {
        index = staticName;
        if (mode !== HPACK_NEVER_INDEXING) {
          for (let entry = staticName; entry < HPACK_NAMES.length && HPACK_NAMES[entry] === name; entry++) {
            if (HPACK_VALUES[entry] === value) { index = entry; exact = true; break; }
          }
        }
      }
      if (exact) {
        hpackEncodeInteger(output, index, 7, 128);
        continue;
      }
      if (mode === HPACK_WITH_INDEXING) this.insert(name, value);
      if (mode === HPACK_WITH_INDEXING) hpackEncodeInteger(output, index, 6, 64);
      else hpackEncodeInteger(output, index, 4, mode === HPACK_NEVER_INDEXING ? 16 : 0);
      if (index === 0) hpackEncodeString(output, name);
      hpackEncodeString(output, value);
    }
    return output;
  }
}

/**
 * Encodes a header list without touching any dynamic table: a field the
 * static table holds whole is its index, any other a literal, never indexed
 * when `neverIndexed` says so (or when it is null: every literal then never
 * indexed, so caller secrets never enter an intermediary's table) and
 * otherwise without indexing. Past `maxBytes` (or 128 fields when bounded by
 * the default) it is H2_HEADER_LIMIT.
 */
export function encodeHeaderBlock(headers: Header[], neverIndexed: boolean[] | null, maxBytes: number, maxHeaders: number): Bytes {
  const output = new Bytes();
  try {
    let total = 0;
    for (let i = 0; i < headers.length; i++) {
      const header = headers[i];
      total = total + header.name.byteLength + header.value.byteLength + 32;
      if (total > maxBytes || i >= maxHeaders) throw new Error("H2_HEADER_LIMIT");
      let match = 0;
      let name = 0;
      for (let index = 1; index < HPACK_NAMES.length; index++) {
        if (HPACK_NAMES[index] === header.name) {
          if (name === 0) name = index;
          if (HPACK_VALUES[index] === header.value) { match = index; break; }
        }
      }
      if (match > 0) hpackEncodeInteger(output, match, 7, 128);
      else {
        hpackEncodeInteger(output, name, 4, neverIndexed === null || neverIndexed[i] ? 16 : 0);
        if (name === 0) hpackEncodeText(output, header.name);
        hpackEncodeText(output, header.value);
      }
    }
    return output;
  } catch (error) { output.close(); throw error; }
}

/** Never indexes caller secrets in a dynamic table; decoder still accepts peer indexing. */
export function encodeHeaders(headers: Header[]): Bytes {
  return encodeHeaderBlock(headers, null, HPACK_MAX_HEADER_BYTES, HPACK_MAX_HEADERS);
}
