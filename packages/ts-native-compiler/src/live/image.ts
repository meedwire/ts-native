/**
 * What a program of macOS loads as a patch (`documentation/reference/HOT_RELOAD.md`): the code already linked, to be copied to memory.
 *
 * A library in a file is read again by the system before the first time it is loaded, which takes longer than all the rest of a
 * change. A process may also ask for memory, write code in it and turn it into code, as any compiler that runs in the program it
 * compiles for does. `imageOf` is the linker of that: it reads the object that the assembler made and gives one block, with the
 * tables of what depends on the place where the block falls. `load-image.ts` is who reads it, and the two change together.
 *
 *   header   10 words of 32 bits: MAGIC, VERSION, bytes of the code (whole pages), bytes of the block, bytes that come in it (the rest
 *            is zero), how many of each table, bytes of the names
 *   tables   own: place, target · outside: place, name, more · doors: name, target · seen: name, place
 *   names    each one ends by a zero; a table has where it begins
 *   block    the code, and in its own pages the data
 *
 * It must not know what a program is. A form that it does not know is an error: whoever called starts the program again.
 */
export const IMAGE_MAGIC = 0x494c544e, IMAGE_VERSION = 1;
/** Pairs of addresses: the door, and the function that goes in it. The linker takes them out of the block. */
export const DOORS_SECTION = "__ntsc_doors";
const PAGE = 16384, HEADER = 40;
const SEGMENT = 0x19, SYMTAB = 2, ZEROFILL = 1, INIT = 9, CODE = 0x80000000;
const enum Kind { Unsigned = 0, Branch = 2, Page = 3, PageOff = 4, GotPage = 5, GotPageOff = 6, Addend = 10 }

interface Section { readonly name: string; readonly address: number; readonly size: number; readonly from: number; readonly align: number; readonly relocations: number; readonly count: number; readonly code: boolean; readonly zero: boolean; at: number }
interface Symbol { readonly name: string; readonly section: number; readonly value: number; readonly seen: boolean }
/** A place of the block, or a name that the program has. */
type Target = { readonly at: number } | { readonly name: string; readonly more: number };

const up = (value: number, to: number): number => Math.ceil(value / to) * to;
const refuse = (why: string): never => { throw new Error(`[live] ${why}`); };

function read(object: Buffer): { sections: Section[]; symbols: Symbol[] } {
  if (object.readUInt32LE(0) !== 0xfeedfacf || object.readUInt32LE(4) !== 0x0100000c) refuse("the object is not of an arm64 Mac");
  const sections: Section[] = [], symbols: Symbol[] = [];
  const text = (at: number, most: number): string => { const end = object.indexOf(0, at); return object.toString("latin1", at, end < 0 ? at + most : Math.min(end, at + most)); };
  for (let i = 0, at = 32; i < object.readUInt32LE(16); i++, at += object.readUInt32LE(at + 4)) {
    const kind = object.readUInt32LE(at);
    if (kind === SEGMENT) for (let n = 0, one = at + 72; n < object.readUInt32LE(at + 64); n++, one += 80) {
      const flags = object.readUInt32LE(one + 64), type = flags & 0xff, name = text(one, 16);
      if (type === INIT) refuse("a patch has code that runs when it is loaded");
      sections.push({
        name, address: Number(object.readBigUInt64LE(one + 32)), size: Number(object.readBigUInt64LE(one + 40)), from: object.readUInt32LE(one + 48), align: 2 ** object.readUInt32LE(one + 52),
        relocations: object.readUInt32LE(one + 56), count: object.readUInt32LE(one + 60), code: (flags & CODE) !== 0, zero: type === ZEROFILL, at: -1,
      });
    } else if (kind === SYMTAB) {
      const table = object.readUInt32LE(at + 8), names = object.readUInt32LE(at + 16);
      for (let n = 0, one = table; n < object.readUInt32LE(at + 12); n++, one += 16) {
        const type = object[one + 4] ?? 0;
        symbols.push({ name: text(names + object.readUInt32LE(one), 1 << 16), section: (type & 0x0e) === 0x0e ? object[one + 5] ?? 0 : 0, value: Number(object.readBigUInt64LE(one + 8)), seen: (type & 0x11) === 1 });
      }
    }
  }
  return { sections, symbols };
}

/** The immediate of a load or of an `add` that has the low bits of an address. A load counts in units of what it loads. */
function withLowBits(word: number, address: number): number {
  const low = address & 4095;
  if ((word & 0x3b000000) !== 0x39000000) return (word | low << 10) >>> 0;
  const unit = (word & 0x04800000) === 0x04800000 && word >>> 30 === 0 ? 4 : word >>> 30;
  if (low % 2 ** unit !== 0) refuse("a load goes to an address that is not aligned");
  return (word | low >> unit << 10) >>> 0;
}
function withPages(word: number, from: number, to: number): number {
  const pages = (to >> 12) - (from >> 12);
  return (word | (pages & 3) << 29 | (pages >> 2 & 0x7ffff) << 5) >>> 0;
}
function withBranch(word: number, from: number, to: number): number { return (word | (to - from >> 2 & 0x3ffffff)) >>> 0; }

export function imageOf(object: Buffer): Buffer {
  const { sections, symbols } = read(object);
  const doors = sections.find((one) => one.name === DOORS_SECTION), kept = sections.filter((one) => one !== doors);
  let end = 0;
  const place = (some: readonly Section[]): void => { for (const one of some) { one.at = up(end, one.align); end = one.at + one.size; } };
  place(kept.filter((one) => one.code));

  const sectionOf = (number: number): Section => sections[number - 1] ?? refuse("a symbol is of no section");
  const symbolOf = (number: number): Symbol => symbols[number] ?? refuse("a reference has no symbol");
  const placeOf = (section: Section, address: number): number => section.at < 0 ? refuse(`a reference goes to ${section.name}`) : section.at + address - section.address;
  const relocationsOf = (section: Section) => {
    const all: { at: number; kind: number; number: number; named: boolean; more: number }[] = [];
    let more = 0;
    for (let n = 0; n < section.count; n++) {
      const word = object.readUInt32LE(section.relocations + n * 8 + 4), kind = word >>> 28, number = word & 0xffffff;
      if (kind === Kind.Addend) { more = number << 8 >> 8; continue; }
      all.push({ at: object.readUInt32LE(section.relocations + n * 8), kind, number, named: (word & 1 << 27) !== 0, more });
      more = 0;
    }
    return all;
  };
  const targetOf = (number: number, more: number): Target => {
    const symbol = symbolOf(number);
    return symbol.section === 0 ? { name: symbol.name, more } : { at: placeOf(sectionOf(symbol.section), symbol.value) + more };
  };

  // The table of addresses, and a jump for each function that is outside: it may be farther than a branch goes.
  const cells = new Map<number, number>(), jumps = new Map<number, number>();
  for (const section of kept) for (const { kind, number } of relocationsOf(section)) {
    const jump = kind === Kind.Branch && symbolOf(number).section === 0;
    if (jump) jumps.set(number, -1);
    if (jump || kind === Kind.GotPage || kind === Kind.GotPageOff) cells.set(number, -1);
  }
  end = up(end, 4);
  for (const number of jumps.keys()) { jumps.set(number, end); end += 12; }
  const code = up(end, PAGE);
  end = code;
  for (const number of cells.keys()) { cells.set(number, end); end += 8; }
  place(kept.filter((one) => !one.code && !one.zero));
  const comes = up(end, 8);
  end = comes;
  place(kept.filter((one) => !one.code && one.zero));
  const whole = up(end, PAGE), block = Buffer.alloc(comes);
  for (const one of kept) if (!one.zero) object.copy(block, one.at, one.from, one.from + one.size);

  const own: number[] = [], outside: number[] = [], opened: number[] = [], seen: number[] = [], names: string[] = [], nameAt = new Map<string, number>();
  let nameBytes = 0;
  // The loader asks the system by the name that C gives, which has one `_` less.
  const nameOf = (name: string): number => {
    const known = nameAt.get(name);
    if (known !== undefined) return known;
    if (!name.startsWith("_")) refuse(`"${name}" is not a name that others see`);
    const at = nameBytes;
    names.push(name.slice(1));
    nameBytes += Buffer.byteLength(name);
    nameAt.set(name, at);
    return at;
  };
  const point = (at: number, target: Target): void => {
    if ("at" in target) { own.push(at, target.at); return; }
    if (target.more < 0) refuse(`an address before "${target.name}"`);
    outside.push(at, nameOf(target.name), target.more);
  };
  const cellOf = (number: number): number => cells.get(number) ?? refuse("a name has no address");
  for (const [number, at] of cells) point(at, targetOf(number, 0));
  for (const [number, at] of jumps) {
    // adrp x16, cell; ldr x16, [x16, cell]; br x16
    block.writeUInt32LE(withPages(0x90000010, at, cellOf(number)), at);
    block.writeUInt32LE(withLowBits(0xf9400210, cellOf(number)), at + 4);
    block.writeUInt32LE(0xd61f0200, at + 8);
  }
  for (const section of kept) for (const { at: offset, kind, number, named, more } of relocationsOf(section)) {
    const at = section.at + offset;
    if (kind === Kind.Unsigned) {
      const inside = Number(block.readBigInt64LE(at));
      point(at, named ? targetOf(number, inside) : { at: placeOf(sectionOf(number), inside) });
      continue;
    }
    const near = (): number => { const target = targetOf(number, more); return "at" in target ? target.at : refuse(`"${target.name}" is not in the patch`); };
    const word = block.readUInt32LE(at);
    block.writeUInt32LE(
      kind === Kind.Branch ? withBranch(word, at, jumps.get(number) ?? near())
        : kind === Kind.Page ? withPages(word, at, near()) : kind === Kind.PageOff ? withLowBits(word, near())
        : kind === Kind.GotPage ? withPages(word, at, cellOf(number)) : kind === Kind.GotPageOff ? withLowBits(word, cellOf(number)) : refuse(`a reference of kind ${kind}`), at);
  }
  if (doors !== undefined) {
    const pairs = relocationsOf(doors).sort((a, b) => a.at - b.at).map(({ number }) => number);
    for (let n = 0; n + 1 < pairs.length; n += 2) {
      const door = targetOf(pairs[n] ?? 0, 0), into = targetOf(pairs[n + 1] ?? 0, 0);
      if (!("name" in door) || !("at" in into)) return refuse("a door is not of the program, or what goes in it is not of the patch");
      opened.push(nameOf(door.name), into.at);
    }
  }
  for (const one of symbols) if (one.seen && one.section !== 0) seen.push(nameOf(one.name), placeOf(sectionOf(one.section), one.value));

  const tables = [...own, ...outside, ...opened, ...seen], head = Buffer.alloc(up(HEADER + tables.length * 4 + nameBytes, 8));
  [IMAGE_MAGIC, IMAGE_VERSION, code, whole, comes, own.length / 2, outside.length / 3, opened.length / 2, seen.length / 2, nameBytes, ...tables].forEach((word, n) => head.writeUInt32LE(word, n * 4));
  head.write(names.map((name) => `${name}\0`).join(""), HEADER + tables.length * 4, "utf8");
  return Buffer.concat([head, block]);
}
