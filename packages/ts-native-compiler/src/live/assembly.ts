/**
 * The two text passes of a live program (`documentation/reference/HOT_RELOAD.md`), over the `.s` that the emitter gives.
 *
 * `openDoors` makes the program that is changed while it runs: each function of the project begins by its DOOR, a word of
 * memory that is zero until a patch puts there the address of the function that takes its place.
 *
 * `cutPatch` makes a patch out of the `.s` of the statements that changed: what the running program already has (the runtime,
 * the variables of modules, the functions that did not change) goes out, and the references to it go through the table of
 * addresses of the loader. What stays is the changed functions, with another name, the new ones, with doors of their own, their
 * constants, and what puts the changed ones in their doors. Whoever calls a changed function
 * calls the one of the program, and so its door: a call always gets to the newest one. A variable that is new takes a place in the
 * POOL, words that the program keeps for that where the collector looks for values.
 *
 * It must NOT know what a program is, or decide what changed: it gets names. A form that it does not know is an error, and
 * whoever called starts the program again.
 */

import { DOORS_SECTION } from "./image.ts";

export type LiveTarget = "arm64-macho" | "arm64-elf" | "x86_64-elf" | "x86_64-coff";

const SECTION = /^\s*\.(?:section|text|data|bss)\b/;
const LABEL = /^\s*([A-Za-z_.$][\w.$]*):\s*$/;
const ATTACHED = /^\s*\.(?:globl|global|private_extern|hidden|weak|weak_definition|type|size|def|p2align|align|balign)\b/;
const TEXT_SECTION = /^\s*\.(?:text\b|section\s+(?:__TEXT,__text|\.text))/;
const BSS_SECTION = /\bbss\b|__bss/;
const HIDDEN = /^\s*\.(?:private_extern|hidden)\b/;
const NAME = /[A-Za-z_.$][\w.$]*/g;

/** Where new variables go, in bytes. The collector reads it at every cycle: it is small, and the program starts again when it is full. */
const POOL_BYTES = 65536;
const POOL = "__ntsc_live_pool";
const ROOTS_END = /^_*ntsc_gc_roots_end:/;
const doorOf = (name: string): string => `__ntsc_door_${name}`;
const isLocal = (name: string): boolean => name.startsWith(".L") || name.startsWith("L");

/** Everything the `.s` gives a name that other files see: what a patch finds in the running program. */
export function definedNames(asm: string): Set<string> {
  const names = new Set<string>();
  for (const line of asm.split("\n")) {
    const name = line.includes(":") ? LABEL.exec(line)?.[1] : undefined;
    if (name !== undefined && !isLocal(name)) names.add(name);
  }
  return names;
}

const NEEDED = [/^\s*(?:bl?|call|callq|jmp|jmpq)\s+([A-Za-z_.$][\w.$]*)/, /([A-Za-z_.$][\w.$]*)@(?:GOT)?PAGE\b/, /:(?:got|lo12|got_lo12):([A-Za-z_.$][\w.$]*)/, /^\s*adrp\s+\w+,\s*([A-Za-z_.$][\w.$]*)\s*$/];

function neededBy(line: string): string | undefined {
  for (const form of NEEDED) {
    const name = form.exec(line)?.[1];
    if (name !== undefined && !isLocal(name)) return name;
  }
  return undefined;
}

/** What the `.s` takes from the system or from itself: a patch cannot ask for anything else that it does not bring. */
export function neededNames(asm: string): Set<string> {
  const names = new Set<string>();
  for (const line of asm.split("\n")) { const name = neededBy(line); if (name !== undefined) names.add(name); }
  return names;
}

function doorLines(target: LiveTarget, name: string, inside: string): string[] {
  const door = doorOf(name);
  switch (target) {
    case "arm64-macho": return [`  adrp x16, ${door}@PAGE`, `  ldr x16, [x16, ${door}@PAGEOFF]`, `  cbz x16, ${inside}`, "  br x16", `${inside}:`];
    case "arm64-elf": return [`  adrp x16, ${door}`, `  ldr x16, [x16, :lo12:${door}]`, `  cbz x16, ${inside}`, "  br x16", `${inside}:`];
    default: return [`  movq ${door}(%rip), %r11`, "  testq %r11, %r11", `  je ${inside}`, "  jmp *%r11", `${inside}:`];
  }
}

const bssSection = (target: LiveTarget): string => target === "arm64-macho" ? ".section __DATA,__bss" : target === "x86_64-coff" ? ".section .bss,\"bw\"" : ".section .bss,\"aw\",@nobits";
const textSection = (target: LiveTarget): string => target === "arm64-macho" ? ".section __TEXT,__text" : ".text";

/** A name that others see. In ELF one of these could come from another library, and the code that is near it would not link: it is ours only. */
const seen = (target: LiveTarget, name: string): string[] => target.endsWith("elf") ? [`.globl ${name}`, `.protected ${name}`] : [`.globl ${name}`];

function cells(target: LiveTarget, names: readonly string[]): string[] {
  return names.length === 0 ? [] : [bssSection(target), ...names.flatMap((name) => [...seen(target, name), "  .p2align 3", `${name}:`, "  .space 8"])];
}

/** The program with a door in each function of `functions` (labels of the `.s`), and which ones have it. All that has a name is seen from outside. */
export function openDoors(asm: string, functions: ReadonlySet<string>, target: LiveTarget): { asm: string; doors: Set<string> } {
  const out: string[] = [], doors = new Set<string>();
  let pool = false;
  for (const line of asm.split("\n")) {
    if (HIDDEN.test(line)) continue;
    const name = line.includes(":") ? LABEL.exec(line)?.[1] : undefined;
    if (ROOTS_END.test(line)) { out.push(...seen(target, POOL), "  .p2align 4", `${POOL}:`, `  .space ${POOL_BYTES}`); pool = true; }
    if (name !== undefined && !isLocal(name)) out.push(...seen(target, name));
    out.push(line);
    if (name === undefined || !functions.has(name) || doors.has(name)) continue;
    out.push(...doorLines(target, name, `.L_ntsc_live_inside_${doors.size}`));
    doors.add(name);
  }
  if (!pool) throw new Error("[live] the program has no place for the roots of the collector");
  return { asm: [...out, ...cells(target, [...doors].map(doorOf)), ""].join("\n"), doors };
}

export interface PatchRequest {
  readonly target: LiveTarget;
  /** What the running program, with the patches it already has, gives a name (`definedNames`). */
  readonly defined: ReadonlySet<string>;
  /** What it takes from outside of it (`neededNames`). */
  readonly needed: ReadonlySet<string>;
  /** The functions of the running program that have a door. */
  readonly doors: ReadonlySet<string>;
  /** Functions of `doors` that this patch puts in place. */
  readonly changed: ReadonlySet<string>;
  /** The functions that this patch brings to the program. */
  readonly fresh: ReadonlySet<string>;
  /** The place in the pool of each variable that the patches before this one brought. */
  readonly pool: ReadonlyMap<string, number>;
  readonly poolUsed: number;
  /** Of this patch, and of no other of the session: what tells its names from those of the others. */
  readonly id: number;
}

interface Piece { readonly name: string | undefined; readonly section: string; readonly text: boolean; readonly lines: string[] }

function piecesOf(asm: string): Piece[] {
  const pieces: Piece[] = [];
  let section = "", text = false, piece: Piece | undefined;
  const open = (name: string | undefined): Piece => {
    const made: Piece = { name, section, text, lines: [] };
    pieces.push(made);
    return made;
  };
  for (const line of asm.split("\n")) {
    if (SECTION.test(line)) { section = line; text = TEXT_SECTION.test(line); piece = undefined; continue; }
    const name = line.includes(":") ? LABEL.exec(line)?.[1] : undefined;
    // In the data each label is a piece: a constant of the patch may be beside a variable that the program has.
    if (name !== undefined && (!text || !isLocal(name))) {
      const attached: string[] = [];
      while (piece !== undefined && piece.lines.length > 0 && ATTACHED.test(piece.lines.at(-1) ?? "")) attached.unshift(piece.lines.pop() ?? "");
      piece = open(name);
      piece.lines.push(...attached);
    }
    piece ??= open(undefined);
    piece.lines.push(line);
  }
  return pieces;
}

/** Lines that put in a register the address of a name of the program that runs, `more` bytes ahead, from the table of the loader. */
function addressOf(target: LiveTarget, to: string, page: string, name: string, more: number): string[] {
  const load = target === "arm64-macho" ? `  ldr ${to}, [${page}, ${name}@GOTPAGEOFF]` : `  ldr ${to}, [${page}, :got_lo12:${name}]`;
  return [load, ...more >= 4096 ? [`  add ${to}, ${to}, #${more >> 12}, lsl #12`] : [], ...(more & 4095) > 0 ? [`  add ${to}, ${to}, #${more & 4095}`] : []];
}

/** The lines for one of the patch where `name` is of the program that is running. */
function outside(target: LiveTarget, line: string, name: string, place: number | undefined): string[] {
  if (target !== "arm64-macho" && target !== "arm64-elf") throw new Error(`[live] no patch yet for ${target}`);
  const symbol = place === undefined ? name : POOL, more = place ?? 0, page = target === "arm64-macho" ? `${symbol}@GOTPAGE` : `:got:${symbol}`;
  if (place === undefined && (/^\s*bl?\s/.test(line) || /^\s*\.(?:quad|xword|8byte)\b/.test(line))) return [line];
  const adrp = /^\s*adrp\s+(x\d+),/.exec(line);
  if (adrp) return [`  adrp ${adrp[1]}, ${page}`];
  const add = /^\s*add\s+(x\d+),\s*(x\d+),\s*(?::lo12:[\w.$]+|[\w.$]+@PAGEOFF)\s*$/.exec(line);
  if (add?.[1] !== undefined && add[2] !== undefined) return addressOf(target, add[1], add[2], symbol, more);
  // The address goes in a register of its own: the one of the page may be read again.
  const memory = /^\s*((?:ld|st)r[a-z]*)\s+(\w+),\s*\[(x\d+),\s*(?::lo12:[\w.$]+|[\w.$]+@PAGEOFF)\]\s*$/.exec(line);
  if (memory?.[3] !== undefined) return [...addressOf(target, "x16", memory[3], symbol, more), `  ${memory[1]} ${memory[2]}, [x16]`];
  throw new Error(`[live] a reference to "${name}" has no form for a patch: ${line.trim()}`);
}

/** What puts the changed functions in their doors: a function that the loader of the system runs, or on a Mac the pairs that `image.ts` reads. */
function opener(target: LiveTarget, id: number, changed: readonly string[], renamed: (name: string) => string): string[] {
  if (target === "arm64-macho") return [`.section __DATA,${DOORS_SECTION}`, "  .p2align 3", ...changed.flatMap((name) => [`  .quad ${doorOf(name)}`, `  .quad ${renamed(name)}`])];
  const start = `__ntsc_live_open_${id}`;
  const body = changed.flatMap((name) => [`  adrp x9, ${renamed(name)}`, `  add x9, x9, :lo12:${renamed(name)}`, `  adrp x10, :got:${doorOf(name)}`, `  ldr x10, [x10, :got_lo12:${doorOf(name)}]`, "  str x9, [x10]"]);
  return [textSection(target), "  .p2align 2", `${start}:`, ...body, "  ret", ".section .init_array,\"aw\"", "  .p2align 3", `  .quad ${start}`];
}

export interface Patch {
  readonly asm: string;
  /** The names that the program has from now on. */
  readonly added: ReadonlySet<string>;
  readonly doors: ReadonlySet<string>;
  readonly pool: ReadonlyMap<string, number>;
  readonly poolUsed: number;
}

export function cutPatch(asm: string, request: PatchRequest): Patch {
  const { target, defined, needed, doors, changed, fresh, id } = request;
  const renamed = (name: string): string => `${name}$${id}`;
  for (const name of changed) if (!doors.has(name)) throw new Error(`[live] "${name}" has no door`);
  const pieces = piecesOf(asm), stays = new Set<Piece>(), byName = new Map<string, Piece>(), labels = new Map<string, Piece>(), pool = new Map(request.pool);
  let used = request.poolUsed;
  for (const piece of pieces) {
    if (piece.name !== undefined) byName.set(piece.name, piece);
    if (piece.text) for (const line of piece.lines) { const name = line.includes(":") ? LABEL.exec(line)?.[1] : undefined; if (name !== undefined) labels.set(name, piece); }
  }
  const waiting: Piece[] = [], added = new Set<string>(), body = new Map<Piece, string[]>();
  const keep = (piece: Piece): void => { if (!stays.has(piece)) { stays.add(piece); waiting.push(piece); } };
  const placeOf = (piece: Piece, name: string): number => {
    const known = pool.get(name);
    if (known !== undefined) return known;
    const place = (used + 15) & ~15, bytes = piece.lines.reduce((sum, line) => sum + Number(/^\s*\.(?:space|skip|zero)\s+(\d+)/.exec(line)?.[1] ?? 0), 0);
    used = place + bytes;
    if (used > POOL_BYTES) throw new Error("[live] there is no more room for new variables");
    pool.set(name, place);
    return place;
  };
  for (const name of [...changed, ...fresh]) {
    const piece = byName.get(name);
    if (piece === undefined) throw new Error(`[live] "${name}" is not in the patch`);
    keep(piece);
  }
  for (let piece = waiting.pop(); piece !== undefined; piece = waiting.pop()) {
    const own = piece;
    body.set(own, own.lines.flatMap((line) => {
      if (/^\s*\.(?:asciz|ascii|string)\b/.test(line)) return [line];
      if (LABEL.test(line) || ATTACHED.test(line)) {
        const name = own.name;
        if (name === undefined || isLocal(name)) return [line];
        // Seen from outside, but not twice: the door gives the name to the loader.
        if (/^\s*\.(?:globl|global)\b/.test(line)) return [];
        if (LABEL.exec(line)?.[1] === name && !changed.has(name)) added.add(name);
        return [changed.has(name) ? line.replace(name, () => renamed(name)) : line];
      }
      let lines = [line];
      for (const [name] of line.matchAll(NAME)) {
        const place = pool.get(name), one = byName.get(name) ?? labels.get(name);
        if (place !== undefined || defined.has(name)) { lines = outside(target, line, name, place); continue; }
        if (one === undefined) continue;
        if (!one.text && BSS_SECTION.test(one.section) && !isLocal(name)) { lines = outside(target, line, name, placeOf(one, name)); continue; }
        // Two functions that the patch brings may be one in the middle of the other; one that the program has is not here.
        if (isLocal(name) && one.text && one !== own && (one.name === undefined || defined.has(one.name))) throw new Error(`[live] "${own.name}" goes into the middle of "${one.name}"`);
        keep(one);
      }
      const wants = neededBy(line);
      if (wants !== undefined && !pool.has(wants) && !defined.has(wants) && !needed.has(wants) && !byName.has(wants) && !labels.has(wants)) throw new Error(`[live] the program that runs does not have "${wants}"`);
      return lines;
    }));
  }
  const out: string[] = [], opened = new Set<string>();
  let section = "";
  for (const piece of pieces) {
    const lines = body.get(piece), name = piece.name;
    if (lines === undefined) continue;
    if (piece.section !== section) { section = piece.section; out.push(section); }
    if (!piece.text) out.push("  .p2align 3");
    if (name === undefined || !fresh.has(name)) { out.push(...name !== undefined && added.has(name) ? seen(target, name) : [], ...lines); continue; }
    const at = lines.findIndex((line) => LABEL.exec(line)?.[1] === name);
    out.push(...seen(target, name), ...lines.slice(0, at + 1), ...doorLines(target, name, `.L_ntsc_live_inside_${opened.size}`), ...lines.slice(at + 1));
    opened.add(name);
  }
  out.push(...cells(target, [...opened].map(doorOf)), ...opener(target, id, [...changed], renamed), "");
  return { asm: out.join("\n"), added: new Set([...added, ...[...opened].map(doorOf)]), doors: opened, pool, poolUsed: used };
}
