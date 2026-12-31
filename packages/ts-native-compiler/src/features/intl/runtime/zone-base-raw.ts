/** The base of IANA in one file, as Android keeps it: a head of 24 bytes with where its two parts are, the names, each with where its zone is, and the zones. */
import { abi, foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import "./zone-raw.ts";

"use raw";

const baseC = foreign.lib("c");
const baseFree = baseC.fn<(address: ptr) => void>("free");
const baseLoad = baseC.fn<(path: ptr, size: i32, from: i32, length: i32) => ptr>("ntsc_intl_zone_file");

const HEAD = 24;
/** 40 bytes of name, with zeros after it, then where the zone starts and its size. */
const ENTRY = 52;
const NAME = 40;

function word(at: number): number {
  return (mem.readU8(at, 0) << 24) | (mem.readU8(at, 1) << 16) | (mem.readU8(at, 2) << 8) | mem.readU8(at, 3);
}

/** The file of the zone `name` out of the base at `path`, as `ntsc_intl_zone_file` gives one; 0 without it. */
export function ntsc_intl_zone_of_base(path: ptr, pathSize: i32, name: ptr, size: i32): ptr {
  const head = baseLoad(path, pathSize, 0, HEAD);
  if (head === 0) return 0;
  const index = word(head + 12), data = word(head + 16);
  baseFree(head);
  if (index < HEAD || data <= index || size >= NAME) return 0;
  const names = baseLoad(path, pathSize, index, data - index);
  if (names === 0) return 0;
  let at = names, from = 0, length = 0;
  while (length === 0 && at + ENTRY <= names + (data - index)) {
    let same = 0;
    while (same < size && mem.readU8(at, same) === mem.readU8(name, same)) same = same + 1;
    if (same === size && mem.readU8(at, same) === 0) {
      from = data + word(at + NAME);
      length = word(at + NAME + 4);
    }
    at = at + ENTRY;
  }
  baseFree(names);
  return length === 0 ? 0 : baseLoad(path, pathSize, from, length);
}
abi.c(ntsc_intl_zone_of_base);
