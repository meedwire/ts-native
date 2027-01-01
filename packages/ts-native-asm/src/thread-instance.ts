/**
 * Threads by copy: the code that a thread's tasks reach is copied, and in the
 * copy every writable global becomes an offset inside the thread's own
 * *instance* (modules, collector, exception state, property caches). The
 * original code does not change, so the program's own thread pays nothing.
 *
 * The instance sits where a thread finds it without a call:
 * - arm64: at the base of the thread's stack, which is INSTANCE_ALIGNMENT bytes
 *   and aligned to it, so `sp` with the low bits cleared is its address;
 * - x86_64: in a thread-local word (see `x86InstanceLoad`).
 *
 * A thread starts by running the program's module initialisation again, but only
 * the declarations its code reads: `_main` arrives with a label before each
 * top-level statement (`threadInitLabel`), and the slices of the declarations
 * that the copy touches become `ntsc_threads_init`.
 *
 * What the runtime finds through `ntsc_threads_image()`, one word each:
 * instance bytes, template address, template offset, template bytes, the start
 * of a thread (the copy of `ntsc_threads_loop`), how many functions may be sent
 * and, for each, the original address and the copy's.
 *
 * A program that is changed while it runs (`RunningThreads`) gets another whole
 * copy, an *image*, with each change that reaches this code: its table has the
 * address of the table of before at the end, and nothing of the first one changes.
 *
 * Contract and design: documentation/reference/THREADS.md.
 */
import type { AsmObjectFormat, AsmPlatform } from "./arch/types";

/** Size and alignment of the block a thread owns: its instance at the base, its stack above. */
export const INSTANCE_ALIGNMENT = 8 * 1024 * 1024;

export const THREAD_LOOP = "ntsc_threads_loop";
const THREAD_INIT = "ntsc_threads_init";
const THREAD_IMAGE = "ntsc_threads_image";
/** ntsc_threads_bind(instance): the thread that calls it has that instance (x86_64; on arm64 its stack says it). */
const THREAD_BIND = "ntsc_threads_bind";
/** ntsc_threads_place(offset): where the thread-local word is from %gs, before the first thread (x86_64 of macOS and Windows). */
const THREAD_PLACE = "ntsc_threads_place";
/** The image of the thread that calls it: only in a program that is changed while it runs. */
const THREAD_OWN = "ntsc_threads_own";
const TABLE = ".L_ntsc_threads_table";
const X86_SLOT = ".L_ntsc_threads_slot";
const COPY = "__thread";

export function threadInitLabel(index: number): string {
  return `.L_ntsc_thread_init_${index}`;
}

export interface ThreadInitStatement {
  /** The symbols that hold a declaration's variable; the other statements have none and never run in a thread. */
  symbols: readonly string[];
  /** It counts one more variable as ready for the numeric lane. */
  counted?: boolean;
}

export interface ThreadIsolationOptions {
  arch: string;
  format: AsmObjectFormat;
  platform: AsmPlatform;
  /** Symbols of the functions that go to a thread. */
  tasks: readonly string[];
  /** Top-level statements of `_main`, in the order of their labels. */
  statements: readonly ThreadInitStatement[];
  /**
   * The function that counts as ready as many variables as x0 (%rax) says. A thread does not make the variables that it never reads, and the lane waits for
   * all of them: without this a program with one such variable would run the general version of every function in its threads.
   */
  absent?: string;
  /** Functions that a thread calls in the program itself, over the C ABI, because they touch only what is locked. */
  shared: ReadonlySet<string>;
  /** Functions that end the program for an error that nobody caught: every task runs inside a `try`, so a thread's copy only stops. */
  fatal: ReadonlySet<string>;
  /** Why a thread may not reach this symbol; null when it may. */
  refuse(symbol: string): string | null;
  /** In the copies, the calls to a function (the key) go to another. */
  instead?: ReadonlyMap<string, string>;
}

/** A task reaches something that belongs to the program's own thread. */
export class ThreadIsolationError extends Error {}

interface Span {
  name: string;
  start: number;
  end: number;
}

interface DataSpan extends Span {
  section: string;
  writable: boolean;
  align: number;
  size: number;
  zero: boolean;
}

const LABEL = /^\s*([A-Za-z_.$][\w.$]*):/;
const TOKEN = /[A-Za-z_.$][\w.$]*/g;
const FALLS_THROUGH_NOT = new Set(["ret", "retq", "b", "br", "brk", "udf", "jmp", "jmpq", "ud2", "hlt"]);
const DROPPED_IN_COPY = /^\.(build_version|globl|global|private_extern|hidden|weak|weak_definition|type|size|p2align|align|balign|loc|file|def|scl|endef)\b/;
const DATA_UNITS: Readonly<Record<string, number>> = {
  ".quad": 8, ".xword": 8, ".8byte": 8, ".long": 4, ".word": 4, ".4byte": 4, ".short": 2, ".hword": 2, ".2byte": 2, ".byte": 1,
};
const RESERVED = new Set([".space", ".zero", ".skip"]);
const TEXT_DATA = /^\.(asciz|ascii|string)\b/;

const ROOTS_START = "_ntsc_gc_roots_start";
const ROOTS_END = "_ntsc_gc_roots_end";
const CONSTANTS_START = ".L_ntsc_constant_data";
const CONSTANTS_STRINGS = ".L_ntsc_constant_strings";
const CONSTANTS_END = ".L_ntsc_constant_data_end";

function isTextSection(section: string): boolean {
  return section === ".text" || /^\.section\s+(__TEXT,__text|\.text)\b/.test(section);
}

function isWritableSection(section: string): boolean {
  if (section === ".data" || section === ".bss") return true;
  return /^\.section\s+(__DATA,|\.data\b|\.bss\b)/.test(section) && !/\.rel\.ro|const/.test(section);
}

/** A name that only its own text sees. */
function isLocal(name: string): boolean {
  return name.startsWith(".L");
}

function roundUp(value: number, step: number): number {
  return Math.ceil(value / step) * step;
}

/** What a text says by name. After a patch it is what the program said and, over it, what the patch says: a program has some 300 thousand labels. */
class Names<T> {
  private own = new Map<string, T>();
  constructor(private readonly below?: Names<T>) {}
  get(name: string): T | undefined { return this.own.get(name) ?? this.below?.get(name); }
  has(name: string): boolean { return this.own.has(name) || this.below?.has(name) === true; }
  set(name: string, value: T): void { this.own.set(name, value); }
  /** Only of this text. */
  names(): string[] { return [...this.own.keys()]; }
  values(): Iterable<T> { return this.own.values(); }
  /** The same names in the text below, that nobody else reads from now on: a program that was changed a hundred times has two texts, and not a hundred. */
  settled(): Names<T> {
    if (this.below === undefined) return this;
    for (const [name, value] of this.own) this.below.set(name, value);
    return this.below;
  }
}

/** The program's text, with the span of each function and each datum. */
class Listing {
  order: Span[] = [];

  lines: string[];

  constructor(
    lines: string[], public functions = new Names<Span>(), public data = new Names<DataSpan>(),
    /** Every label inside a function, to the function's name. */
    public owner = new Names<string>(),
  ) {
    this.lines = lines;
    let section = "";
    const outer: string[] = [];
    let fn: Span | null = null;
    let datum: DataSpan | null = null;
    let constants = false;
    let align = 1;
    const close = (at: number): void => {
      if (fn !== null) fn.end = at;
      if (datum !== null) datum.end = at;
      fn = null;
      datum = null;
    };
    for (let at = 0; at < lines.length; at++) {
      const line = lines[at]!;
      const text = line.trim();
      if (text === "") continue;
      if (text.startsWith(".pushsection")) {
        close(at);
        outer.push(section);
        section = text.replace(".pushsection", ".section");
        continue;
      }
      if (text.startsWith(".popsection")) {
        close(at);
        section = outer.pop() ?? "";
        continue;
      }
      if (/^\.(section|text|data|bss)\b/.test(text)) {
        close(at);
        section = text;
        continue;
      }
      const name = LABEL.exec(line)?.[1];
      if (isTextSection(section)) {
        if (name === undefined) {
          // Data in the middle of a function ends it: the rest would be missing from the copy.
          if (fn === null && !/^(\.|\/\/|#)/.test(text)) throw new Error(`[threads] an instruction outside any function: ${lines.slice(Math.max(0, at - 6), at + 1).join(" | ")}`);
          continue;
        }
        if (!name.startsWith(".L") && !(name.startsWith("L") && section.includes("__TEXT")) && !/^\d/.test(name)) {
          close(at);
          fn = { name, start: at, end: lines.length };
          this.functions.set(name, fn);
          this.order.push(fn);
        }
        if (fn !== null) this.owner.set(name, fn.name);
        continue;
      }
      const alignment = /^\.(p2align|align|balign)\s+(\d+)/.exec(text);
      if (alignment !== null) {
        align = alignment[1] === "balign" ? Number(alignment[2]) : 2 ** Number(alignment[2]);
        continue;
      }
      if (name !== undefined) {
        if (name === CONSTANTS_START) constants = true;
        if (name === CONSTANTS_END) constants = false;
        close(at);
        datum = {
          name, start: at, end: lines.length, section, align, size: 0, zero: true,
          writable: isWritableSection(section) && !constants && name !== CONSTANTS_END && !name.startsWith(".L_ntsc_array_mold_"),
        };
        align = 1;
        this.data.set(name, datum);
      }
    }
    for (const span of this.data.values()) if (span.writable) this.measure(span);
  }

  /** The directives that hold a datum's bytes. */
  bytes(span: Span): string[] {
    const out: string[] = [];
    for (let at = span.start; at < span.end; at++) {
      const text = this.lines[at]!.replace(LABEL, "").trim();
      if (text !== "" && !text.startsWith("//") && !text.startsWith("#") && !DROPPED_IN_COPY.test(text)) out.push(text);
    }
    return out;
  }

  /** The function as a text that does not say which numbers its labels and its constants have: two that are the same do the same. */
  meaning(fn: Span, inside: ReadonlySet<string> = new Set()): string {
    const places = new Map<string, string>();
    const place = (word: string, what: string): string => {
      const known = places.get(word) ?? `<${what}${places.size}>`;
      places.set(word, known);
      return known;
    };
    const out: string[] = [];
    for (let at = fn.start + 1; at < fn.end; at++) {
      const text = this.lines[at]!.trim();
      if (text === "" || text.startsWith("//") || DROPPED_IN_COPY.test(text)) continue;
      out.push(TEXT_DATA.test(text) ? text : text.replace(TOKEN, (word) => {
        if (word === fn.name) return "<itself>";
        if (this.owner.get(word) === fn.name) return place(word, "label");
        const datum = isLocal(word) ? this.data.get(word) : undefined;
        if (datum === undefined) return word;
        if (datum.writable || inside.has(word)) return place(word, `${datum.size} bytes `);
        return `{${this.meaning(datum, new Set([...inside, word]))}}`;
      }));
    }
    return out.join("\n");
  }

  /**
   * Takes from the text of a patch the functions that `brings` says or that are not here, and the constants and variables that
   * they need; what they had here with the same name is no longer reached. The names that only a text sees get `mark`.
   */
  take(patch: Listing, brings: ReadonlySet<string>, main: string, mark: string): Listing {
    const next = this.fork();
    const spans: Span[] = [], waiting = [main, ...patch.functions.names().filter((name) => name !== main && (brings.has(name) || !this.functions.has(name)))];
    const seen = new Set(waiting);
    const own = (word: string): boolean => isLocal(word) || word === main;
    for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
      const span = patch.functions.get(name) ?? patch.data.get(name)!;
      spans.push(span);
      for (let at = span.start; at < span.end; at++) {
        for (const word of operands(patch.lines[at]!).match(TOKEN) ?? []) {
          if (seen.has(word) || !patch.data.has(word) || (!isLocal(word) && this.data.has(word))) continue;
          seen.add(word);
          waiting.push(word);
        }
      }
    }
    for (const span of spans) {
      const start = next.lines.length, name = own(span.name) ? span.name + mark : span.name, fn = patch.functions.get(span.name) === span;
      for (let at = span.start; at < span.end; at++) {
        const line = patch.lines[at]!;
        next.lines.push(TEXT_DATA.test(line.trim()) ? line : line.replace(TOKEN, (word) => own(word) && (patch.owner.has(word) || patch.data.has(word)) ? word + mark : word));
      }
      const moved = { ...span, name, start, end: next.lines.length };
      if (!fn) {
        next.data.set(name, { ...patch.data.get(span.name)!, ...moved });
        continue;
      }
      if (patch.fallsThrough(span)) throw new Error(`[threads] ${span.name} of a patch goes on into the function after it`);
      const before = next.functions.get(name), at = before === undefined ? -1 : next.order.indexOf(before);
      if (at < 0) next.order.push(moved);
      else next.order[at] = moved;
      next.functions.set(name, moved);
      for (let line = start; line < moved.end; line++) {
        const label = LABEL.exec(next.lines[line]!)?.[1];
        if (label !== undefined) next.owner.set(label, name);
      }
    }
    return next;
  }

  /** The same lists, that may grow apart from these; the lines are of both, and only grow. */
  private fork(): Listing {
    const next = new Listing([], new Names(this.functions), new Names(this.data), new Names(this.owner));
    next.order = [...this.order];
    next.lines = this.lines;
    return next;
  }

  /** For the text that takes the place of the one it was made from. */
  settle(): void {
    this.functions = this.functions.settled();
    this.data = this.data.settled();
    this.owner = this.owner.settled();
  }

  private measure(span: DataSpan): void {
    for (const text of this.bytes(span)) {
      const directive = /^(\.\w+)\s+(.*)$/.exec(text);
      const values = directive?.[2]!.split(",").map((value) => value.trim()) ?? [];
      const name = directive?.[1] ?? "";
      if (RESERVED.has(name)) {
        span.size += Number(values[0]);
        if (values.length > 1 && Number(values[1]) !== 0) span.zero = false;
      } else if (DATA_UNITS[name] !== undefined) {
        span.size += DATA_UNITS[name] * values.length;
        if (values.some((value) => Number(value) !== 0)) span.zero = false;
      } else {
        throw new Error(`[threads] writable datum ${span.name} has a directive without a size: ${text}`);
      }
    }
  }

  /** Whether the function's last instruction goes on into the next function. */
  fallsThrough(fn: Span): boolean {
    for (let at = fn.end - 1; at >= fn.start; at--) {
      const text = this.lines[at]!.trim();
      if (text === "" || text.startsWith("//") || (text.startsWith(".") && !LABEL.test(text))) continue;
      if (LABEL.test(text)) return true;
      return !FALLS_THROUGH_NOT.has(text.split(/\s/, 1)[0]!);
    }
    return true;
  }
}

/** The part of a line that names symbols: an instruction's operands, or the values of a data directive. */
function operands(line: string): string {
  const text = line.trim();
  if (text === "" || text.startsWith("//") || LABEL.test(line)) return "";
  if (text.startsWith(".") && !DATA_UNITS[text.split(/\s/, 1)[0]!]) return "";
  const gap = text.search(/\s/);
  return gap < 0 ? "" : text.slice(gap);
}

interface Reach {
  functions: Set<string>;
  /** Writable data: they move to the instance. */
  touched: Set<string>;
  /** Constant data that names code: a copy of them names the copy. */
  tables: Set<string>;
}

/** An entry that makes module variables: the one of the program, and after it the one of each patch. */
interface Entry {
  readonly main: Span;
  /** The line where each statement starts, and where the last one ends. */
  readonly marks: readonly number[];
  readonly statements: readonly ThreadInitStatement[];
}

function entryOf(listing: Listing, main: Span | undefined, statements: readonly ThreadInitStatement[], mark = ""): Entry {
  if (main === undefined) throw new Error("[threads] the program has no entry");
  const at = new Map<string, number>();
  for (let line = main.start; line < main.end; line++) {
    const name = LABEL.exec(listing.lines[line]!)?.[1];
    if (name !== undefined) at.set(name, line);
  }
  const marks: number[] = [];
  for (let index = 0; index <= statements.length; index++) {
    const line = at.get(threadInitLabel(index) + mark);
    if (line === undefined) throw new Error(`[threads] the program entry lost the label of statement ${index}`);
    marks.push(line);
  }
  return { main, marks, statements };
}

/** Of an image: its number, 0 for the one that the program starts with. */
interface ImageOptions extends ThreadIsolationOptions {
  readonly image?: number;
  /** The number of the image that this one takes the place of. */
  readonly before?: number;
}

class Isolation {
  private readonly reach: Reach = { functions: new Set(), touched: new Set(), tables: new Set() };
  private readonly offsets = new Map<string, number>();
  private readonly included: Array<Set<number>>;
  /** Who first reached each function, to say in an error how a task got there. */
  private readonly from = new Map<string, string>();
  /** The names that keep meaning the program's own code. */
  private readonly stays: ReadonlySet<string>;
  private readonly fatal: ReadonlySet<string>;
  private templateStart = 0;
  private instanceBytes = 0;
  /** What the name of a copy ends with. */
  private readonly suffix: string;
  /** An image that goes in a library: the constants that only the program's text sees go with it. */
  private readonly apart: boolean;
  private readonly instead: ReadonlyMap<string, string>;

  constructor(private readonly listing: Listing, private readonly entries: readonly Entry[], private readonly options: ImageOptions) {
    this.apart = (options.image ?? 0) > 0;
    this.suffix = this.apart ? `${COPY}${options.image}` : COPY;
    this.instead = new Map([...options.instead ?? []].map(([from, to]) => [this.symbol(from), this.symbol(to)]));
    this.included = entries.map(() => new Set());
    this.stays = new Set([...options.shared].map((name) => this.host(name)));
    this.fatal = new Set([...options.fatal].map((name) => this.symbol(name)));
  }

  /** What the tasks reach, all of it. */
  walk(tasks: readonly string[], loop = true): Readonly<Reach> {
    if (loop) this.visitFunction(this.function(this.host(THREAD_LOOP)).name, "");
    for (const task of tasks) this.visitFunction(this.function(this.symbol(task)).name, "");
    // The entry's own prologue and end, then the declarations the copy reads, until nothing new appears.
    if (loop) this.visitEntry(this.entries[0]!);
    if (loop && this.options.absent !== undefined) this.visitFunction(this.function(this.options.absent).name, "");
    for (let again = true; again;) {
      again = false;
      this.entries.forEach((entry, which) => {
        const included = this.included[which]!;
        entry.statements.forEach((statement, index) => {
          const read = statement.symbols.find((symbol) => this.reach.touched.has(symbol));
          if (read === undefined || included.has(index)) return;
          if (which > 0 && included.size === 0) this.visitEntry(entry);
          included.add(index);
          this.visitLines(entry, entry.marks[index]!, entry.marks[index + 1]!, read);
          again = true;
        });
      });
    }
    return this.reach;
  }

  /** The copy, from `.text` on. */
  run(): string[] {
    const loop = this.function(this.host(THREAD_LOOP));
    const tasks = [...new Set(this.options.tasks)].map((name) => this.function(this.symbol(name)));
    this.walk(this.options.tasks);
    this.place();

    const out: string[] = [".text"];
    this.listing.order.forEach((fn, at) => {
      if (!this.reach.functions.has(fn.name)) return;
      out.push(this.codeAlignment());
      const instead = this.instead.get(fn.name);
      if (this.fatal.has(fn.name)) out.push(`${fn.name}${this.suffix}:`, this.options.arch === "arm64" ? "brk #1" : "ud2");
      else if (instead !== undefined) out.push(`${fn.name}${this.suffix}:`, `${this.options.arch === "arm64" ? "b" : "jmp"} ${instead}${this.suffix}`);
      else {
        this.copy(fn.start, fn.end, out);
        // What is not named by anything would not go in the library.
        if (this.apart && this.listing.fallsThrough(fn)) out.push(`b ${this.listing.order[at + 1]!.name}${this.suffix}`);
      }
    });
    this.init(out);
    this.support(out);
    this.constants(loop, tasks, out);
    return out;
  }

  /** The declarations that the copy reads, made again: one function for each entry that has some. */
  private init(out: string[]): void {
    const name = `${this.host(THREAD_INIT)}${this.suffix}`;
    const parts = this.entries.flatMap((entry, which) => which === 0 || this.included[which]!.size > 0 ? [{ entry, included: this.included[which]!, name: which === 0 ? name : `${name}_${which}` }] : []);
    if (parts.length > 1) {
      out.push(this.codeAlignment(), `${name}:`, "stp x29, x30, [sp, #-16]!", "mov x29, sp");
      parts[0]!.name = `${name}_0`;
      for (const part of parts) out.push(`bl ${part.name}`);
      out.push("ldp x29, x30, [sp], #16", "ret");
    }
    for (const { entry: { main, marks, statements }, included, name: label } of parts) {
      out.push(this.codeAlignment(), `${label}:`);
      this.copy(main.start + 1, marks[0]!, out);
      const left = this.options.absent === undefined ? 0 : statements.filter((statement, index) => statement.counted === true && !included.has(index)).length;
      if (left > 0) out.push(...this.options.arch === "arm64" ? [`mov x0, #${left}`, `bl ${this.options.absent}${this.suffix}`] : [`movq $${left}, %rax`, `call ${this.options.absent}${this.suffix}`]);
      for (const index of [...included].sort((a, b) => a - b)) this.copy(marks[index]!, marks[index + 1]!, out);
      this.copy(marks.at(-1)!, main.end, out);
    }
  }

  /** How the program's own calls spell a function. */
  private symbol(name: string): string {
    return this.options.format === "elf" || name.startsWith("_") ? name : `_${name}`;
  }

  /** How C spells it: on Windows its entry with the system's ABI, apart from the program's own. */
  private host(name: string): string {
    return this.options.format === "macho" ? `_${name}` : name;
  }

  private function(name: string): Span {
    const found = this.listing.functions.get(name);
    if (found === undefined) throw new Error(`[threads] function ${name} is not in the program`);
    return found;
  }

  private visitFunction(name: string, from: string): void {
    const pending: Array<[string, string]> = [[name, from]];
    while (pending.length > 0) {
      const [next, source] = pending.pop()!;
      if (this.reach.functions.has(next)) continue;
      this.reach.functions.add(next);
      this.from.set(next, source);
      this.check(next, source);
      if (this.fatal.has(next)) continue;
      const instead = this.instead.get(next);
      if (instead !== undefined) {
        pending.push([this.function(instead).name, next]);
        continue;
      }
      const fn = this.listing.functions.get(next)!;
      this.scan(fn.start, fn.end, (called) => pending.push([called, next]), next);
      if (this.listing.fallsThrough(fn)) {
        const following = this.listing.order[this.listing.order.indexOf(fn) + 1];
        if (following !== undefined) pending.push([following.name, next]);
      }
    }
  }

  private visitEntry(entry: Entry): void {
    this.visitLines(entry, entry.main.start, entry.marks[0]!, "");
    this.visitLines(entry, entry.marks.at(-1)!, entry.main.end, "");
  }

  private visitLines(entry: Entry, start: number, end: number, from: string): void {
    this.scan(start, end, (called) => {
      if (called !== entry.main.name) this.visitFunction(called, from);
    }, from);
  }

  private scan(start: number, end: number, call: (name: string) => void, from: string): void {
    for (let at = start; at < end; at++) {
      for (const word of operands(this.listing.lines[at]!).match(TOKEN) ?? []) {
        const owner = this.listing.owner.get(word);
        if (owner !== undefined) {
          if (!this.stays.has(owner)) call(owner);
          continue;
        }
        const datum = this.listing.data.get(word);
        if (datum === undefined) continue;
        if (datum.writable) {
          if (this.reach.touched.has(word)) continue;
          this.check(word, from);
          this.reach.touched.add(word);
          if (this.apart && !datum.zero) this.scan(datum.start, datum.end, call, from);
        } else if (!this.reach.tables.has(word) && ((this.apart && isLocal(word)) || this.namesCode(datum))) {
          this.reach.tables.add(word);
          this.scan(datum.start, datum.end, call, from);
        }
      }
    }
  }

  private namesCode(datum: Span): boolean {
    for (let at = datum.start; at < datum.end; at++) {
      for (const word of operands(this.listing.lines[at]!).match(TOKEN) ?? []) if (this.listing.owner.has(word)) return true;
    }
    return false;
  }

  private check(symbol: string, from: string): void {
    const reason = this.options.refuse(symbol);
    if (reason === null) return;
    const path: string[] = [];
    for (let at = from; at !== "" && path.length < 12; at = this.from.get(at) ?? "") path.push(at);
    const trail = process.env.NTSC_THREADS_TRACE === "1" && path.length > 0 ? ` [${symbol} <- ${path.join(" <- ")}]` : "";
    throw new ThreadIsolationError(reason + trail);
  }

  /** The ELF of x86_64 writes the collector's marks without the first `_`. */
  private rootsMark(name: string): string {
    return this.listing.data.has(name) ? name : name.slice(1);
  }

  /** Gives every touched datum its place: zeroed ones first, then the ones with a template, between the collector's marks. */
  private place(): void {
    const rootsStart = this.rootsMark(ROOTS_START), rootsEnd = this.rootsMark(ROOTS_END);
    const touched = [...this.reach.touched].map((name) => this.listing.data.get(name)!).filter((datum) => datum.name !== rootsStart && datum.name !== rootsEnd);
    let at = 0;
    const put = (datum: DataSpan): void => {
      at = roundUp(at, Math.max(16, datum.align));
      this.offsets.set(datum.name, at);
      at += datum.size;
    };
    if (this.reach.touched.has(rootsStart)) this.offsets.set(rootsStart, 0);
    for (const datum of touched) if (datum.zero) put(datum);
    at = roundUp(at, 16);
    this.templateStart = at;
    for (const datum of touched) if (!datum.zero) put(datum);
    this.instanceBytes = roundUp(at, 16);
    if (this.reach.touched.has(rootsEnd)) this.offsets.set(rootsEnd, this.instanceBytes);
  }

  private codeAlignment(): string {
    return this.options.arch === "arm64" ? ".p2align 2" : ".p2align 4";
  }

  private copy(start: number, end: number, out: string[]): void {
    for (let at = start; at < end; at++) {
      const line = this.listing.lines[at]!;
      const text = line.trim();
      if (text === "" || text.startsWith("//") || DROPPED_IN_COPY.test(text)) continue;
      const label = LABEL.exec(line)?.[1];
      const datum = label === undefined ? operands(line).match(TOKEN)?.find((word) => this.offsets.has(word)) : undefined;
      const renamed = text.replace(TOKEN, (word) => this.renamed(word));
      if (datum === undefined) out.push(renamed);
      else if (this.options.arch === "arm64") rewriteArm64(renamed, datum, this.offsets.get(datum)!, out);
      else rewriteX86(renamed, datum, this.offsets.get(datum)!, this.x86InstanceLoad(), out);
    }
  }

  private renamed(word: string): string {
    const owner = this.listing.owner.get(word);
    if (owner !== undefined) return this.stays.has(owner) ? word : word + this.suffix;
    return this.reach.tables.has(word) || word === this.host(THREAD_INIT) || (this.options.image !== undefined && word === this.host(THREAD_OWN)) ? word + this.suffix : word;
  }

  /** Loads the instance's address without touching the flags. */
  private x86InstanceLoad(): (register: string) => string[] {
    if (this.options.format === "elf") {
      return (register) => [`movq .L_ntsc_threads_instance@gottpoff(%rip), %${register}`, `movq %fs:(%${register}), %${register}`];
    }
    return (register) => [`movq ${X86_SLOT}(%rip), %${register}`, `movq %gs:(%${register}), %${register}`];
  }

  /** The table of an image has a name that the image after it can use. */
  private table(image = this.options.image): string {
    return image === undefined ? TABLE : this.host(`ntsc_threads_table_${image}`);
  }

  /** The functions the runtime calls by name, and the thread-local word of x86_64. */
  private support(out: string[]): void {
    if (this.options.image !== undefined) {
      const { image, format } = this.options, table = this.table();
      const answer = format === "macho" ? [`adrp x0, ${table}@PAGE`, `add x0, x0, ${table}@PAGEOFF`, "ret"] : [`adrp x0, ${table}`, `add x0, x0, :lo12:${table}`, "ret"];
      const own = this.host(THREAD_OWN);
      out.push(".p2align 2", `${this.host(THREAD_IMAGE)}:`, ...answer, ".p2align 2", `${own}${this.suffix}:`, ...answer);
      // The program's own thread has no image, and no code of it asks: the name is only there to link.
      if (image === 0) out.push(".p2align 2", `${own}:`, ...answer, ".p2align 2", ...[THREAD_BIND, THREAD_PLACE, THREAD_INIT].map((name) => `${this.host(name)}:`), "ret");
      return;
    }
    const [image, bind, place, init] = [THREAD_IMAGE, THREAD_BIND, THREAD_PLACE, THREAD_INIT].map((name) => this.host(name));
    const { arch, format, platform } = this.options;
    for (const name of [image, bind, place, init]) out.push(`.globl ${name}`, ...(format === "elf" ? [`.hidden ${name}`] : format === "macho" ? [`.private_extern ${name}`] : []));
    if (arch === "arm64") {
      const page = format === "macho" ? ["adrp x0, .L_ntsc_threads_table@PAGE", "add x0, x0, .L_ntsc_threads_table@PAGEOFF"] : ["adrp x0, .L_ntsc_threads_table", "add x0, x0, :lo12:.L_ntsc_threads_table"];
      out.push(".p2align 2", `${image}:`, ...page, "ret", ".p2align 2", `${bind}:`, `${place}:`, `${init}:`, "ret");
      return;
    }
    const argument = platform === "windows" ? "rcx" : "rdi";
    out.push(".p2align 4", `${init}:`, "retq", ".p2align 4", `${image}:`, "leaq .L_ntsc_threads_table(%rip), %rax", "retq", ".p2align 4", `${bind}:`);
    if (format === "elf") {
      out.push("movq .L_ntsc_threads_instance@gottpoff(%rip), %rax", `movq %${argument}, %fs:(%rax)`, `${place}:`, "retq",
        '.section .tbss,"awT",@nobits', ".p2align 3", ".L_ntsc_threads_instance:", ".zero 8");
      return;
    }
    out.push(`movq ${X86_SLOT}(%rip), %rax`, `movq %${argument}, %gs:(%rax)`, "retq",
      ".p2align 4", `${place}:`, `movq %${argument}, ${X86_SLOT}(%rip)`, "retq",
      ".data", ".p2align 3", `${X86_SLOT}:`, ".quad 0");
  }

  private constants(loop: Span, tasks: readonly Span[], out: string[]): void {
    const { format } = this.options;
    out.push(format === "macho" ? ".section __DATA_CONST,__const" : format === "elf" ? '.section .data.rel.ro,"aw"' : '.section .rdata,"dr"');
    const datum = (span: Span): void => {
      for (const text of this.listing.bytes(span)) out.push(TEXT_DATA.test(text) ? text : text.replace(TOKEN, (word) => this.renamed(word)));
    };
    // What lies between these is a constant of the program: here they are together, and so nothing is.
    const between = [CONSTANTS_START, CONSTANTS_STRINGS, CONSTANTS_END].filter((name) => this.reach.tables.has(name));
    if (between.length > 0) out.push(".p2align 4", ...between.map((name) => `${name}${this.suffix}:`));
    for (const name of this.reach.tables) {
      if (between.includes(name)) continue;
      out.push(".p2align 4", `${name}${this.suffix}:`);
      datum(this.listing.data.get(name)!);
    }
    out.push(".p2align 4", ".L_ntsc_threads_template:");
    let at = this.templateStart;
    for (const [name, offset] of this.offsets) {
      const span = this.listing.data.get(name)!;
      if (offset < this.templateStart || span.zero) continue;
      if (offset > at) out.push(`.space ${offset - at}`);
      datum(span);
      at = offset + span.size;
    }
    out.push(".p2align 3", `${this.table()}:`,
      `.quad ${this.instanceBytes}`, ".quad .L_ntsc_threads_template", `.quad ${this.templateStart}`, `.quad ${at - this.templateStart}`,
      `.quad ${loop.name}${this.suffix}`, `.quad ${tasks.length}`);
    for (const task of tasks) out.push(`.quad ${task.name}`, `.quad ${task.name}${this.suffix}`);
    const { image } = this.options;
    if (image !== undefined) out.push(`.quad ${image === 0 ? 0 : this.table(this.options.before)}`);
  }
}

/** `name` or `name + 8`, and how much it adds. */
function addendOf(text: string, name: string): { spelled: string; addend: number } {
  const at = text.indexOf(name);
  const rest = /^\s*([+-])\s*(\d+)/.exec(text.slice(at + name.length));
  if (rest === null) return { spelled: name, addend: 0 };
  return { spelled: name + rest[0], addend: rest[1] === "-" ? -Number(rest[2]) : Number(rest[2]) };
}

function rewriteArm64(text: string, name: string, offset: number, out: string[]): void {
  const { spelled, addend } = addendOf(text, name);
  const target = offset + addend;
  const page = /^adrp\s+(x\d+)\s*,/.exec(text);
  if (page !== null && !text.includes(":got:") && !text.includes("@GOTPAGE")) {
    const register = page[1]!;
    out.push(`mov ${register}, sp`, `and ${register}, ${register}, #0x${(2n ** 64n - BigInt(INSTANCE_ALIGNMENT)).toString(16)}`);
    if (target >= 4096) out.push(`add ${register}, ${register}, #${target >> 12}, lsl #12`);
    return;
  }
  const low = [`${spelled}@PAGEOFF`, `:lo12:${spelled}`].find((form) => text.includes(form));
  if (low === undefined) throw new Error(`[threads] no copy for this use of ${name}: ${text}`);
  out.push(text.replace(low, `#${target & 4095}`));
}

const X86_GENERAL = ["rax", "rbx", "rcx", "rdx", "rsi", "rdi", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15"];

/** The 64-bit register that a general register is part of; null for the others (`%xmm0`). */
function x86Whole(register: string): string | null {
  const numbered = /^(r\d+)[bwd]?$/.exec(register);
  if (numbered !== null) return numbered[1]!;
  const letter = /^[er]?([abcd])[xl]$/.exec(register);
  if (letter !== null) return `r${letter[1]}x`;
  const index = /^[er]?(si|di|bp)l?$/.exec(register);
  return index === null ? null : `r${index[1]}`;
}

function rewriteX86(text: string, name: string, offset: number, load: (register: string) => string[], out: string[]): void {
  const { spelled, addend } = addendOf(text, name);
  const place = `${spelled}(%rip)`;
  if (!text.includes(place)) throw new Error(`[threads] no copy for this use of ${name}: ${text}`);
  const target = offset + addend;
  // A load into a general register reaches the instance through that register.
  const loaded = /^(?:mov|lea)\w*\s+[^,]*\(%rip\)\s*,\s*%(\w+)$/.exec(text);
  const own = loaded === null ? null : x86Whole(loaded[1]!);
  if (own !== null) {
    out.push(...load(own), text.replace(place, `${target}(%${own})`));
    return;
  }
  if (/%[er]?sp\b/.test(text) || /^(push|pop|call|jmp)/.test(text)) throw new Error(`[threads] no copy for this use of ${name}: ${text}`);
  const used = new Set([...text.matchAll(/%(\w+)/g)].map((match) => x86Whole(match[1]!)));
  const scratch = X86_GENERAL.find((register) => !used.has(register))!;
  out.push(`pushq %${scratch}`, ...load(scratch), text.replace(place, `${target}(%${scratch})`), `popq %${scratch}`);
}

function withCopy(assembly: string, options: ImageOptions): string {
  const { arch, platform } = options;
  // An x86_64 library loaded by Android has no thread storage at a fixed place, and a 32-bit thread has no room for its copy.
  if ((arch !== "arm64" && arch !== "x86_64") || (arch === "x86_64" && platform === "android")) {
    throw new ThreadIsolationError(`[threads] native:threads does not run on ${platform} ${arch}: build for arm64`);
  }
  const listing = new Listing(assembly.split("\n"));
  const main = listing.functions.get(options.format === "elf" ? "main" : "_main");
  const copy = new Isolation(listing, [entryOf(listing, main, options.statements)], options).run();
  return `${listing.lines.join("\n")}\n${copy.join("\n")}\n`;
}

/** The program's assembly with the threads' copy after it. */
export function isolateThreads(assembly: string, options: ThreadIsolationOptions): string {
  return withCopy(assembly, options);
}

/** What a patch has for the threads. */
export interface ThreadChange {
  /** Its number, that no other patch has. */
  readonly id: number;
  /** As the emitter gives it, with the label of each statement of its entry. */
  readonly assembly: string;
  /** Of the patch. Its `tasks` are all the ones that may be sent from now on. */
  readonly options: ThreadIsolationOptions;
  /** Functions that were sent and that no call of the new text sends: who still holds one may send it, if it still can go. */
  readonly formerTasks: readonly string[];
  /** The functions, by their symbols, that take the place of the ones that the program has. */
  readonly brings: ReadonlySet<string>;
  /** The ones of `brings` that may do something else now. */
  readonly touched: ReadonlySet<string>;
  /** Tasks that a thread may be in the middle of, with what they made (a worker): their code may not change. */
  readonly keeps: readonly string[];
}

export interface ThreadImage {
  /** `RunningThreads.symbol`: its code is now the one in `assembly`. */
  readonly symbol: string;
  readonly assembly: string;
}

/** The code of the threads of a program that is changed while it runs. */
export class RunningThreads {
  /** The function that says which image is the newest: an image takes its place. */
  readonly symbol: string;
  /** Undefined until something asks for it: reading the text of a program takes longer than a change. */
  private now: { readonly listing: Listing; readonly entries: readonly Entry[]; readonly reach: Readonly<Reach> } | undefined;
  private image = 0;

  /** `assembly`: the program without the copy, as the emitter gives it. */
  constructor(private assembly: string, private options: ThreadIsolationOptions) {
    if (options.arch !== "arm64") throw new Error(`[live] no patch yet for the threads of ${options.arch}`);
    this.symbol = options.format === "macho" ? `_${THREAD_IMAGE}` : THREAD_IMAGE;
  }

  /** The program with its first image. */
  start(): string {
    return withCopy(this.assembly, { ...this.options, image: 0 });
  }

  /** Reads the program, which the first change would wait for. */
  warm(): void { this.read(); }

  private read() {
    if (this.now !== undefined) return this.now;
    const listing = new Listing(this.assembly.split("\n")), entries = [entryOf(listing, listing.functions.get(this.options.format === "elf" ? "main" : "_main"), this.options.statements)];
    this.assembly = "";
    return this.now = { listing, entries, reach: new Isolation(listing, entries, this.options).walk(this.options.tasks, true) };
  }

  /** The image that the change asks for, if it reaches the code of the threads. `commit` is for when the program takes it. */
  change({ id, assembly, options, formerTasks, brings, touched, keeps }: ThreadChange): { readonly image: ThreadImage | undefined; readonly commit: () => void } {
    const mainName = options.format === "elf" ? "main" : "_main", mark = `$${id}`;
    const now = this.read(), before = now.listing;

    const patch = new Listing(assembly.split("\n"));
    const given = new Set(options.statements.flatMap((statement) => statement.symbols));
    const listing = before.take(patch, brings, mainName, mark);
    const entries = [
      ...now.entries.map((entry) => ({ ...entry, statements: entry.statements.map((one) => one.symbols.some((symbol) => given.has(symbol)) ? { symbols: [] } : one) })),
      entryOf(listing, listing.functions.get(mainName + mark), options.statements, mark),
    ];
    const isOther = (name: string): boolean => {
      const old = before.functions.get(name), now = listing.functions.get(name);
      return old !== undefined && now !== undefined && old !== now && before.meaning(old) !== listing.meaning(now);
    };
    const changes = (reach: Readonly<Reach>): string | undefined => [...touched].find((name) => reach.functions.has(name) && isOther(name)) ?? [...given].find((name) => reach.touched.has(name));

    if (keeps.length > 0) {
      const changed = changes(new Isolation(before, now.entries, this.options).walk(keeps, false));
      if (changed !== undefined) throw new Error(`[live] a worker keeps what its code made, and its code changed (${changed})`);
    }
    // A function that no call sends now may read what a thread cannot read any more: then it cannot be sent.
    const former = formerTasks.filter((task) => {
      try {
        new Isolation(listing, entries, { ...options, image: id }).walk([task], false);
        return true;
      } catch (error) {
        if (error instanceof ThreadIsolationError) return false;
        throw error;
      }
    });
    const next: ImageOptions = { ...options, tasks: [...options.tasks, ...former], image: id, before: this.image };
    const known = new Set(this.options.tasks), isNew = next.tasks.some((task) => !known.has(task)) || changes(now.reach) !== undefined;
    const isolation = new Isolation(listing, entries, next);
    const made = isNew ? isolation.run() : undefined;
    return {
      image: made && { symbol: this.symbol, assembly: `${made.join("\n")}\n` },
      commit: () => {
        listing.settle();
        this.now = { listing, entries, reach: made === undefined ? now.reach : isolation.walk([], false) };
        this.options = next;
        if (made !== undefined) this.image = id;
      },
    };
  }
}
