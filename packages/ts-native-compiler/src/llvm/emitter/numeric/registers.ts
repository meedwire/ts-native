/**
 * Gives each unlimited register of a function a real one, a frame slot, or nothing when its value is made again at each
 * use. Linear scan over whole live intervals; the interval of least use per length gives way.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Knows the calling convention, not the processor (its registers come as a `RegisterFile`) nor instruction text.
 */
import type { RegisterFile } from "./machine.ts";
import { INVERSE, type Code, type Instruction, type Reg } from "./code.ts";

export type Place =
  | { readonly kind: "register"; readonly number: number }
  | { readonly kind: "slot"; readonly index: number }
  /** Produced where it is used by the instruction that defines it. */
  | { readonly kind: "again"; readonly by: Instruction };

export interface Allocation {
  readonly code: Code;
  readonly places: readonly Place[];
  readonly slots: number;
  /** Callee-saved registers it writes. */
  readonly savedIntegers: readonly number[];
  readonly savedFloats: readonly number[];
  /** Registers in caller-saved places whose value is needed after instruction `at`. */
  readonly liveAcross: (at: number) => readonly Reg[];
}

/** Without a call the instruction leaves every other register alone; `box` saves what it disturbs by itself. */
function isCall(i: Instruction): boolean { return i.op === "call"; }
function isPure(i: Instruction): boolean {
  switch (i.op) {
    case "param": case "store": case "storeModule": case "checkText": case "label": case "jump": case "branch": case "call": case "return": case "box": return false;
    default: return true;
  }
}

interface Interval { readonly reg: Reg; start: number; end: number; weight: number; crosses: boolean; place: number }

/** A branch over a jump becomes one branch to where the jump goes. */
function withoutJumps(code: Code): Code {
  const list: Instruction[] = [], depths: number[] = [];
  const reaches = (from: number, name: string): boolean => {
    for (let at = from; at < code.list.length; at++) { const i = code.list[at]!; if (i.op !== "label") return false; if (i.name === name) return true; }
    return false;
  };
  for (let at = 0; at < code.list.length; at++) {
    const i = code.list[at]!, after = code.list[at + 1], over = i.op === "branch" && after?.op === "jump" && reaches(at + 2, i.to);
    list.push(over ? { ...i, condition: INVERSE[i.condition], to: after.to } : i);
    depths.push(code.depths[at]!);
    if (over) at += 1;
  }
  return { ...code, list, depths };
}

/** Drops instructions whose result nobody reads. */
function withoutDead(code: Code): Code {
  const uses = new Uint32Array(code.floats.length), keep = new Uint8Array(code.list.length).fill(1);
  const count = (i: Instruction, by: number): void => { for (const reg of i.uses) uses[reg]! += by; for (const reg of i.keeps ?? []) uses[reg]! += by; };
  for (const i of code.list) count(i, 1);
  for (let changed = true; changed;) {
    changed = false;
    for (let at = code.list.length - 1; at >= 0; at--) {
      const i = code.list[at]!;
      if (!keep[at] || !isPure(i) || i.def === null) continue;
      const own = i.uses.filter((reg) => reg === i.def).length;
      if (uses[i.def]! > own && !(i.op === "copy" && i.uses[0] === i.def)) continue;
      keep[at] = 0;
      changed = true;
      count(i, -1);
    }
  }
  return { ...code, list: code.list.filter((_, at) => keep[at]), depths: code.depths.filter((_, at) => keep[at]) };
}

/**
 * Writes a temporary straight into the register it is then copied to, when nothing mentions that register in between.
 * The stretch starts at the outermost loop the temporary is first written in, so that no turn sees the early write, and
 * every way through it reaches the copy.
 */
function withoutCopies(code: Code): Code {
  const mentions = new Map<Reg, { first: number; last: number }>();
  const mention = (reg: Reg, at: number): void => { const m = mentions.get(reg); if (m) m.last = at; else mentions.set(reg, { first: at, last: at }); };
  code.list.forEach((i, at) => { for (const reg of i.uses) mention(reg, at); for (const reg of i.keeps ?? []) mention(reg, at); if (i.def !== null) mention(i.def, at); });
  const labels = new Map(code.list.flatMap((i, at) => (i.op === "label" ? [[i.name, at] as const] : [])));
  const list = [...code.list], depths = [...code.depths], gone = new Set<number>();
  for (let at = 0; at < list.length; at++) {
    const copy = list[at]!;
    if (copy.op !== "copy" || copy.def === null) continue;
    const to = copy.def, from = copy.uses[0]!, span = mentions.get(from)!;
    if (to === from || code.floats[to] !== code.floats[from] || span.last !== at || list[span.first]!.op === "param" || list[span.first]!.def !== from) continue;
    let start = span.first;
    if (depths[start]! > depths[at]!) { while (start > 0 && depths[start - 1]! > depths[at]!) start -= 1; }
    let free = true;
    for (let j = start; j < at && free; j++) {
      const i = list[j]!;
      // Leaving a loop, or skipping the copy, would show the early write.
      if (depths[j]! < depths[at]! || i.op === "return") free = false;
      if (i.op === "jump" || i.op === "branch") { const target = labels.get(i.to)!; if (target < start || target > at) free = false; }
      if (gone.has(j)) continue;
      if (i.def === to || i.keeps?.includes(to)) free = false;
      // The first write may read the old value: every instruction reads before it writes.
      if (i.uses.includes(to) && !(j === span.first && start === span.first)) free = false;
    }
    if (!free) continue;
    for (let j = span.first; j < at; j++) {
      const i = list[j]!, rename = (reg: Reg): Reg => (reg === from ? to : reg);
      if (i.def === from || i.uses.includes(from) || i.keeps?.includes(from)) {
        list[j] = { ...i, def: i.def === from ? to : i.def, uses: i.uses.map(rename), ...(i.keeps ? { keeps: i.keeps.map(rename) } : {}) };
      }
    }
    gone.add(at);
    const target = mentions.get(to)!;
    target.first = Math.min(target.first, span.first);
  }
  return { ...code, list: list.filter((_, at) => !gone.has(at)), depths: depths.filter((_, at) => !gone.has(at)) };
}

/** Live intervals: an instruction reads at 2i and writes at 2i + 1. */
function intervalsOf(code: Code): Interval[] {
  const { list, depths } = code, words = (code.floats.length + 31) >>> 5, labels = new Map<string, number>();
  const starts: number[] = [];
  list.forEach((i, at) => {
    const before = list[at - 1];
    if (at === 0 || i.op === "label" || before?.op === "jump" || before?.op === "branch" || before?.op === "return") starts.push(at);
    if (i.op === "label") labels.set(i.name, starts.length - 1);
  });
  const blocks = starts.map((start, b) => ({ start, end: starts[b + 1] ?? list.length, reads: new Uint32Array(words), writes: new Uint32Array(words), into: new Uint32Array(words), out: new Uint32Array(words) }));
  const has = (set: Uint32Array, reg: Reg): boolean => (set[reg >>> 5]! & (1 << (reg & 31))) !== 0;
  const add = (set: Uint32Array, reg: Reg): void => { set[reg >>> 5]! |= 1 << (reg & 31); };
  for (const block of blocks) for (let at = block.start; at < block.end; at++) {
    const i = list[at]!;
    for (const reg of [...i.uses, ...(i.keeps ?? [])]) if (!has(block.writes, reg)) add(block.reads, reg);
    if (i.def !== null) add(block.writes, i.def);
  }
  const next = blocks.map((block, b) => {
    const last = list[block.end - 1]!, out: number[] = [];
    if (last.op === "jump" || last.op === "branch") out.push(labels.get(last.to)!);
    if (last.op !== "jump" && last.op !== "return" && b + 1 < blocks.length) out.push(b + 1);
    return out;
  });
  for (let changed = true; changed;) {
    changed = false;
    for (let b = blocks.length - 1; b >= 0; b--) {
      const block = blocks[b]!;
      for (let w = 0; w < words; w++) {
        let out = block.out[w]!;
        for (const s of next[b]!) out |= blocks[s]!.into[w]!;
        const into = block.reads[w]! | (out & ~block.writes[w]!);
        if (out >>> 0 !== block.out[w] || into >>> 0 !== block.into[w]) { block.out[w] = out; block.into[w] = into; changed = true; }
      }
    }
  }
  const intervals = code.floats.map((_, reg): Interval => ({ reg, start: Infinity, end: -Infinity, weight: 0, crosses: false, place: -1 }));
  const touch = (reg: Reg, at: number): void => { const i = intervals[reg]!; if (at < i.start) i.start = at; if (at > i.end) i.end = at; };
  for (const block of blocks) {
    for (let reg = 0; reg < code.floats.length; reg++) {
      if (has(block.into, reg)) touch(reg, block.start * 2);
      if (has(block.out, reg)) touch(reg, block.end * 2);
    }
    for (let at = block.start; at < block.end; at++) {
      const i = list[at]!, weight = 10 ** Math.min(depths[at]!, 6);
      for (const reg of i.uses) { touch(reg, at * 2); intervals[reg]!.weight += weight; }
      for (const reg of i.keeps ?? []) touch(reg, at * 2);
      // Parameters are all there from the start.
      if (i.def !== null) { touch(i.def, i.op === "param" ? 0 : at * 2 + 1); intervals[i.def]!.weight += weight; }
    }
  }
  return intervals.filter((i) => i.end !== -Infinity);
}

/** The register of an argument in the general convention, or null for one that travels on the stack. */
export function argumentIndex(reals: readonly number[], at: number, generalArguments: number): number | null {
  const real = reals.indexOf(at);
  return real >= 0 ? real : at < generalArguments ? at + 1 : null;
}

/** Registers a value would rather have, so that moves disappear: arguments, results and the other side of a copy. */
function wishesOf(code: Code, functions: ReadonlyMap<string, readonly boolean[]>, file: RegisterFile): { readonly fixed: Map<Reg, number>; readonly partners: Map<Reg, Reg[]> } {
  const fixed = new Map<Reg, number>(), partners = new Map<Reg, Reg[]>();
  const pair = (a: Reg, b: Reg): void => { if (code.floats[a] === code.floats[b]) { partners.set(a, [...(partners.get(a) ?? []), b]); partners.set(b, [...(partners.get(b) ?? []), a]); } };
  const result = (reg: Reg): void => { const number = code.floats[reg] ? 0 : file.integerResult; if (number !== null && !fixed.has(reg)) fixed.set(reg, number); };
  for (const i of code.list) {
    if (i.op === "param") fixed.set(i.def!, i.index);
    else if (i.op === "copy") pair(i.def!, i.uses[0]!);
    else if (i.op === "return") { for (const reg of i.uses) result(reg); }
    else if (i.op === "call") {
      const floats = functions.get(i.callee) ?? [];
      let integers = i.first, reals = 0;
      i.uses.forEach((reg, at) => { const index = i.outside ? argumentIndex(i.outside, at, file.generalArguments) : floats[at] ? reals++ : integers++; if (index !== null && !fixed.has(reg)) fixed.set(reg, index); });
      if (i.def !== null) result(i.def);
    }
  }
  return { fixed, partners };
}

/** `argumentFloats`: for each callee, which arguments travel in floating-point registers. */
export function allocate(source: Code, argumentFloats: ReadonlyMap<string, readonly boolean[]>, file: RegisterFile): Allocation {
  const code = withoutCopies(withoutJumps(withoutDead(source))), intervals = intervalsOf(code), { fixed, partners } = wishesOf(code, argumentFloats, file);
  const calls = code.list.flatMap((i, at) => (isCall(i) ? [at * 2] : []));
  for (const i of intervals) i.crosses = calls.some((at) => i.start < at && i.end > at + 1);
  const places: Place[] = code.floats.map(() => ({ kind: "slot", index: -1 }));
  const byReg = new Map(intervals.map((i) => [i.reg, i]));
  let slots = 0;
  const scan = (float: boolean): number[] => {
    const caller = float ? file.floatCaller : file.integerCaller, callee = float ? file.floatCallee : file.integerCallee, touched = new Set<number>();
    const owner = new Map<number, Interval>();
    const evict = (i: Interval): void => {
      const again = code.again.get(i.reg);
      i.place = -1;
      places[i.reg] = again ? { kind: "again", by: again } : { kind: "slot", index: slots++ };
    };
    const cost = (i: Interval): number => (i.weight * (code.again.has(i.reg) ? 0.5 : 1)) / (i.end - i.start + 1);
    const give = (i: Interval, number: number): void => { owner.set(number, i); i.place = number; places[i.reg] = { kind: "register", number }; };
    for (const i of intervals.filter((x) => code.floats[x.reg] === float).sort((a, b) => a.start - b.start || a.end - b.end)) {
      for (const [number, other] of owner) if (other.end < i.start) owner.delete(number);
      const allowed = i.crosses ? callee : [...caller, ...callee], free = allowed.filter((number) => !owner.has(number));
      if (free.length > 0) {
        const wished = [fixed.get(i.reg) ?? -1, ...(partners.get(i.reg) ?? []).map((reg) => byReg.get(reg)?.place ?? -1), ...(partners.get(i.reg) ?? []).map((reg) => fixed.get(reg) ?? -1)];
        const number = wished.find((n) => free.includes(n)) ?? free.find((n) => touched.has(n) || caller.includes(n)) ?? free[0]!;
        give(i, number);
        continue;
      }
      let victim = i, number = -1;
      for (const candidate of allowed) { const other = owner.get(candidate)!; if (cost(other) < cost(victim)) { victim = other; number = candidate; } }
      evict(victim);
      if (victim !== i) give(i, number);
    }
    for (const i of intervals) if (code.floats[i.reg] === float && callee.includes(i.place)) touched.add(i.place);
    return [...touched].sort((a, b) => a - b);
  };
  const savedIntegers = scan(false), savedFloats = scan(true);
  const callerSaved = (i: Interval): boolean => i.place >= 0 && (code.floats[i.reg] ? file.floatCaller : file.integerCaller).includes(i.place);
  return {
    code, places, slots, savedIntegers, savedFloats,
    liveAcross: (at) => intervals.filter((i) => i.start < at * 2 && i.end > at * 2 + 1 && callerSaved(i)).map((i) => i.reg),
  };
}
