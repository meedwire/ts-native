/**
 * RegExp of ECMAScript as a runtime compiled in: a parser to a node tree and a
 * backtracking matcher in continuation-passing style over the code points of
 * the subject. Literals, `.`, classes (ranges, negation, \d \w \s and their
 * negations), anchors (^ $ with the m flag), \b \B, capturing, non-capturing
 * and named groups, alternation, greedy and lazy quantifiers (* + ? {n,m}),
 * back references (numbered and named), lookahead and lookbehind, and the
 * flags g i m s y u (i folds ASCII and Latin-1). exec/test with lastIndex,
 * and the string methods (match, matchAll, replace, replaceAll, search, split)
 * that the lowering sends here when the argument's type is RegExp.
 *
 * Strings are UTF-8 bytes (the ts-native contract): the subject is decoded to
 * code points for matching and every index the API reports is in UTF-16 units.
 * `index` and `indices` of a match are in the head of its list, and `groups`
 * (`groups.ts`) with them. Not yet: `input`, case folding beyond Latin-1
 * (except in `\p{…}`), v flag, and of the Unicode properties only the ones of
 * `properties.ts`.
 */
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_mem_value_address_native, __ntsc_string_slice_native } from "native:ts";

// --- nodes ------------------------------------------------------------------------------

const __NTSC_RE_CHAR = 0;
const __NTSC_RE_ANY = 1;
const __NTSC_RE_CLASS = 2;
const __NTSC_RE_START = 3;
const __NTSC_RE_END = 4;
const __NTSC_RE_WORD_BOUNDARY = 5;
const __NTSC_RE_NOT_WORD_BOUNDARY = 6;
const __NTSC_RE_GROUP = 7;
const __NTSC_RE_REPEAT = 8;
const __NTSC_RE_BACKREF = 9;
const __NTSC_RE_LOOKAHEAD = 10;
const __NTSC_RE_LOOKBEHIND = 11;

export class __NtscRegExpNode {
  kind: number;
  code: number;
  /** Pairs of first and last; one with a negative last is a `\p{…}`, which only `properties.ts` reads. */
  ranges: number[];
  negated: boolean;
  capture: number;
  alternatives: __NtscRegExpNode[][];
  body: __NtscRegExpNode | null;
  min: number;
  max: number;
  greedy: boolean;

  constructor(kind: number) {
    this.kind = kind;
    this.code = 0;
    this.ranges = [];
    this.negated = false;
    this.capture = -1;
    this.alternatives = [];
    this.body = null;
    this.min = 0;
    this.max = 0;
    this.greedy = true;
  }
}

/** Reads a `\p{…}`, and looks a character up in the ones of a class; both are null in a program that cannot have one, which has no table either. */
let __ntsc_re_property_reader: ((parser: __NtscRegExpParser, ranges: number[], negated: boolean, inClass: boolean) => void) | null = null;
let __ntsc_re_property_lookup: ((ranges: number[], code: number, ignoreCase: boolean) => boolean) | null = null;

export function __ntsc_re_use_properties(reader: (parser: __NtscRegExpParser, ranges: number[], negated: boolean, inClass: boolean) => void, lookup: (ranges: number[], code: number, ignoreCase: boolean) => boolean): void {
  __ntsc_re_property_reader = reader;
  __ntsc_re_property_lookup = lookup;
}

export function __ntsc_re_syntax_error(source: string, message: string): SyntaxError {
  return new SyntaxError("Invalid regular expression: /" + source + "/: " + message);
}

/** A text ready to be matched: its code points, and the position (`length` units) of each one. Read once by who goes through the text. */
interface __NtscRegExpSubject {
  text: string;
  codes: number[];
  offsets: number[];
}

function __ntsc_re_subject(text: string): __NtscRegExpSubject {
  const codes: number[] = [], offsets: number[] = [];
  __ntsc_re_decode(text, codes, offsets);
  return { text, codes, offsets };
}

/** The subject of the last `exec` that has where to go on from, for the loop of a program over one text. */
let __ntsc_re_kept: __NtscRegExpSubject | undefined;

/** The first of OFFSETS, which grow, that is at UNIT or after it. */
function __ntsc_re_code_at(offsets: number[], unit: number): number {
  let low = 0, high = offsets.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (offsets[middle]! < unit) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The code point of more than one byte that starts with BYTE at INDEX, times 8, plus how many bytes it takes. */
function __ntsc_re_wide(text: string, index: number, byte: number): number {
  if (byte >= 0xf0 && index + 3 < text.byteLength) {
    return (((byte & 7) << 18) | ((text.byteAt(index + 1) & 63) << 12) | ((text.byteAt(index + 2) & 63) << 6) | (text.byteAt(index + 3) & 63)) * 8 + 4;
  }
  if (byte >= 0xe0 && index + 2 < text.byteLength) return (((byte & 15) << 12) | ((text.byteAt(index + 1) & 63) << 6) | (text.byteAt(index + 2) & 63)) * 8 + 3;
  if (byte >= 0xc0 && index + 1 < text.byteLength) return (((byte & 31) << 6) | (text.byteAt(index + 1) & 63)) * 8 + 2;
  return byte * 8 + 1;
}

/** The code points of a string, with the position (`length` units) of each one. */
function __ntsc_re_decode(text: string, codes: number[], offsets: number[]): void {
  let index = 0, unit = 0;
  while (index < text.byteLength) {
    __ntsc_array_push_native(offsets, unit);
    const byte = text.byteAt(index);
    let code = byte;
    let size = 1;
    if (byte >= 0x80) {
      const wide = __ntsc_re_wide(text, index, byte);
      code = wide >> 3;
      size = wide & 7;
    }
    __ntsc_array_push_native(codes, code);
    index += size;
    unit += size === 4 ? 2 : 1;
  }
  __ntsc_array_push_native(offsets, unit);
}

function __ntsc_re_push_range(ranges: number[], low: number, high: number): void {
  __ntsc_array_push_native(ranges, low);
  __ntsc_array_push_native(ranges, high);
}

function __ntsc_re_digit_ranges(ranges: number[]): void {
  __ntsc_re_push_range(ranges, 48, 57);
}

function __ntsc_re_word_ranges(ranges: number[]): void {
  __ntsc_re_push_range(ranges, 48, 57);
  __ntsc_re_push_range(ranges, 65, 90);
  __ntsc_re_push_range(ranges, 95, 95);
  __ntsc_re_push_range(ranges, 97, 122);
}

function __ntsc_re_space_ranges(ranges: number[]): void {
  __ntsc_re_push_range(ranges, 9, 13);
  __ntsc_re_push_range(ranges, 32, 32);
  __ntsc_re_push_range(ranges, 0xa0, 0xa0);
  __ntsc_re_push_range(ranges, 0x1680, 0x1680);
  __ntsc_re_push_range(ranges, 0x2000, 0x200a);
  __ntsc_re_push_range(ranges, 0x2028, 0x2029);
  __ntsc_re_push_range(ranges, 0x202f, 0x202f);
  __ntsc_re_push_range(ranges, 0x205f, 0x205f);
  __ntsc_re_push_range(ranges, 0x3000, 0x3000);
  __ntsc_re_push_range(ranges, 0xfeff, 0xfeff);
}

/** The complement of sorted, non-overlapping ranges over 0..0x10ffff. */
function __ntsc_re_complement(ranges: number[]): number[] {
  const sorted = __ntsc_re_sort_ranges(ranges);
  const out: number[] = [];
  let next = 0;
  let index = 0;
  while (index < sorted.length) {
    const low = sorted[index]!;
    const high = sorted[index + 1]!;
    if (low > next) __ntsc_re_push_range(out, next, low - 1);
    if (high + 1 > next) next = high + 1;
    index += 2;
  }
  if (next <= 0x10ffff) __ntsc_re_push_range(out, next, 0x10ffff);
  return out;
}

function __ntsc_re_sort_ranges(ranges: number[]): number[] {
  const out: number[] = [];
  let index = 0;
  while (index < ranges.length) {
    __ntsc_array_push_native(out, ranges[index]!);
    __ntsc_array_push_native(out, ranges[index + 1]!);
    index += 2;
  }
  // Insertion sort by low bound (classes are small).
  let i = 2;
  while (i < out.length) {
    const low = out[i]!;
    const high = out[i + 1]!;
    let at = i - 2;
    while (at >= 0 && out[at]! > low) {
      out[at + 2] = out[at]!;
      out[at + 3] = out[at + 1]!;
      at -= 2;
    }
    out[at + 2] = low;
    out[at + 3] = high;
    i += 2;
  }
  return out;
}

// --- parser -----------------------------------------------------------------------------

export class __NtscRegExpParser {
  codes: number[];
  position: number;
  source: string;
  captureCount: number;
  names: string[];
  nameIndexes: number[];
  unicode: boolean;
  dotAll: boolean;

  constructor(source: string, unicode: boolean, dotAll: boolean) {
    this.codes = [];
    const offsets: number[] = [];
    __ntsc_re_decode(source, this.codes, offsets);
    this.position = 0;
    this.source = source;
    this.captureCount = 0;
    this.names = [];
    this.nameIndexes = [];
    this.unicode = unicode;
    this.dotAll = dotAll;
  }

  done(): boolean {
    return this.position >= this.codes.length;
  }

  peek(): number {
    return this.position < this.codes.length ? this.codes[this.position]! : -1;
  }

  /** The text from here to the character `end`, which it also takes. */
  textUntil(end: number): string {
    let text = "";
    while (!this.done() && this.peek() !== end) {
      text = text + __ntsc_string_from_point(this.peek());
      this.position += 1;
    }
    this.position += 1;
    return text;
  }

  /** Alternatives separated by | up to `)` or the end. */
  parseAlternatives(): __NtscRegExpNode[][] {
    const alternatives: __NtscRegExpNode[][] = [];
    let current: __NtscRegExpNode[] = [];
    while (!this.done()) {
      const code = this.peek();
      if (code === 41) break;
      if (code === 124) {
        this.position += 1;
        __ntsc_array_push_native(alternatives, current);
        current = [];
        continue;
      }
      const atom = this.parseAtom();
      if (atom === null) continue;
      __ntsc_array_push_native(current, this.parseQuantifier(atom));
    }
    __ntsc_array_push_native(alternatives, current);
    return alternatives;
  }

  parseQuantifier(atom: __NtscRegExpNode): __NtscRegExpNode {
    const code = this.peek();
    let min = -1;
    let max = -1;
    if (code === 42) {
      min = 0;
      max = Infinity;
      this.position += 1;
    } else if (code === 43) {
      min = 1;
      max = Infinity;
      this.position += 1;
    } else if (code === 63) {
      min = 0;
      max = 1;
      this.position += 1;
    } else if (code === 123) {
      const saved = this.position;
      this.position += 1;
      const low = this.parseInteger();
      if (low >= 0) {
        let high = low;
        if (this.peek() === 44) {
          this.position += 1;
          const parsed = this.parseInteger();
          high = parsed >= 0 ? parsed : Infinity;
        }
        if (this.peek() === 125) {
          this.position += 1;
          min = low;
          max = high;
          if (max < min) throw __ntsc_re_syntax_error(this.source, "numbers out of order in {} quantifier");
        } else {
          this.position = saved;
        }
      } else {
        this.position = saved;
      }
      if (min < 0) {
        // A literal '{' (Annex B).
        return atom;
      }
    }
    if (min < 0) return atom;
    if (atom.kind === __NTSC_RE_START || atom.kind === __NTSC_RE_END || atom.kind === __NTSC_RE_LOOKBEHIND) {
      throw __ntsc_re_syntax_error(this.source, "Nothing to repeat");
    }
    const repeat = new __NtscRegExpNode(__NTSC_RE_REPEAT);
    repeat.body = atom;
    repeat.min = min;
    repeat.max = max;
    if (this.peek() === 63) {
      repeat.greedy = false;
      this.position += 1;
    }
    return repeat;
  }

  parseInteger(): number {
    let value = -1;
    while (!this.done()) {
      const code = this.peek();
      if (code < 48 || code > 57) break;
      value = (value < 0 ? 0 : value) * 10 + (code - 48);
      this.position += 1;
    }
    return value;
  }

  parseAtom(): __NtscRegExpNode | null {
    const code = this.codes[this.position]!;
    this.position += 1;
    if (code === 94) return new __NtscRegExpNode(__NTSC_RE_START);
    if (code === 36) return new __NtscRegExpNode(__NTSC_RE_END);
    if (code === 46) {
      const any = new __NtscRegExpNode(__NTSC_RE_ANY);
      any.negated = this.dotAll;
      return any;
    }
    if (code === 40) return this.parseGroup();
    if (code === 91) return this.parseClass();
    if (code === 92) return this.parseEscape(false);
    if (code === 42 || code === 43 || code === 63) throw __ntsc_re_syntax_error(this.source, "Nothing to repeat");
    if (code === 41) throw __ntsc_re_syntax_error(this.source, "Unmatched ')'");
    const char = new __NtscRegExpNode(__NTSC_RE_CHAR);
    char.code = code;
    return char;
  }

  parseGroup(): __NtscRegExpNode {
    let kind = __NTSC_RE_GROUP;
    let capture = -1;
    let negated = false;
    if (this.peek() === 63) {
      this.position += 1;
      const next = this.peek();
      this.position += 1;
      if (next === 58) {
        capture = -1;
      } else if (next === 61 || next === 33) {
        kind = __NTSC_RE_LOOKAHEAD;
        negated = next === 33;
      } else if (next === 60 && (this.peek() === 61 || this.peek() === 33)) {
        kind = __NTSC_RE_LOOKBEHIND;
        negated = this.peek() === 33;
        this.position += 1;
      } else if (next === 60) {
        const name = this.textUntil(62);
        this.captureCount += 1;
        capture = this.captureCount;
        __ntsc_array_push_native(this.names, name);
        __ntsc_array_push_native(this.nameIndexes, capture);
      } else {
        throw __ntsc_re_syntax_error(this.source, "Invalid group");
      }
    } else {
      this.captureCount += 1;
      capture = this.captureCount;
    }
    const group = new __NtscRegExpNode(kind);
    group.capture = capture;
    group.negated = negated;
    group.alternatives = this.parseAlternatives();
    if (this.peek() !== 41) throw __ntsc_re_syntax_error(this.source, "Unterminated group");
    this.position += 1;
    return group;
  }

  /** An escape; in a class, \b is a backspace and class escapes add ranges. */
  parseEscape(inClass: boolean): __NtscRegExpNode {
    if (this.done()) throw __ntsc_re_syntax_error(this.source, "\\ at end of pattern");
    const code = this.codes[this.position]!;
    this.position += 1;
    const node = new __NtscRegExpNode(__NTSC_RE_CLASS);
    if (this.unicode && (code === 112 || code === 80)) {
      if (__ntsc_re_property_reader === null) throw __ntsc_re_syntax_error(this.source, "\\p{...} is not supported");
      __ntsc_re_property_reader(this, node.ranges, code === 80, inClass);
      return node;
    }
    if (code === 100 || code === 68) {
      __ntsc_re_digit_ranges(node.ranges);
      node.negated = code === 68;
      return node;
    }
    if (code === 119 || code === 87) {
      __ntsc_re_word_ranges(node.ranges);
      node.negated = code === 87;
      return node;
    }
    if (code === 115 || code === 83) {
      __ntsc_re_space_ranges(node.ranges);
      node.negated = code === 83;
      return node;
    }
    if (!inClass && code === 98) return new __NtscRegExpNode(__NTSC_RE_WORD_BOUNDARY);
    if (!inClass && code === 66) return new __NtscRegExpNode(__NTSC_RE_NOT_WORD_BOUNDARY);
    if (!inClass && code >= 49 && code <= 57) {
      this.position -= 1;
      const reference = new __NtscRegExpNode(__NTSC_RE_BACKREF);
      reference.capture = this.parseInteger();
      return reference;
    }
    if (!inClass && code === 107 && this.peek() === 60) {
      this.position += 1;
      const name = this.textUntil(62);
      const reference = new __NtscRegExpNode(__NTSC_RE_BACKREF);
      reference.capture = -1;
      reference.alternatives = [];
      reference.min = this.__ntsc_name_reference(name);
      return reference;
    }
    const char = new __NtscRegExpNode(__NTSC_RE_CHAR);
    char.code = this.escapeCode(code, inClass);
    return char;
  }

  __ntsc_name_reference(name: string): number {
    // Resolved after parsing (a name can be defined later): kept as a negative id.
    __ntsc_array_push_native(this.pendingNames, name);
    return -this.pendingNames.length;
  }

  pendingNames: string[] = [];

  escapeCode(code: number, inClass: boolean): number {
    if (code === 110) return 10;
    if (code === 114) return 13;
    if (code === 116) return 9;
    if (code === 118) return 11;
    if (code === 102) return 12;
    if (code === 48 && !(this.peek() >= 48 && this.peek() <= 57)) return 0;
    if (inClass && code === 98) return 8;
    if (code === 99) {
      const letter = this.peek();
      if ((letter >= 65 && letter <= 90) || (letter >= 97 && letter <= 122)) {
        this.position += 1;
        return letter % 32;
      }
      return 92;
    }
    if (code === 120) {
      const value = this.parseHex(2);
      return value >= 0 ? value : 120;
    }
    if (code === 117) {
      if (this.peek() === 123 && this.unicode) {
        this.position += 1;
        let value = 0;
        while (!this.done() && this.peek() !== 125) {
          value = value * 16 + __ntsc_re_hex_digit(this.peek());
          this.position += 1;
        }
        this.position += 1;
        return value;
      }
      const value = this.parseHex(4);
      return value >= 0 ? value : 117;
    }
    return code;
  }

  parseHex(count: number): number {
    let value = 0;
    let index = 0;
    while (index < count) {
      const digit = this.position + index < this.codes.length ? __ntsc_re_hex_digit(this.codes[this.position + index]!) : -1;
      if (digit < 0) return -1;
      value = value * 16 + digit;
      index += 1;
    }
    this.position += count;
    return value;
  }

  parseClass(): __NtscRegExpNode {
    const node = new __NtscRegExpNode(__NTSC_RE_CLASS);
    if (this.peek() === 94) {
      node.negated = true;
      this.position += 1;
    }
    while (!this.done() && this.peek() !== 93) {
      const low = this.classAtom(node.ranges);
      if (low < 0) continue;
      if (this.peek() === 45 && this.position + 1 < this.codes.length && this.codes[this.position + 1] !== 93) {
        this.position += 1;
        const high = this.classAtom(node.ranges);
        if (high < 0) {
          if (this.unicode) throw __ntsc_re_syntax_error(this.source, "Invalid character class");
          __ntsc_re_push_range(node.ranges, low, low);
          __ntsc_re_push_range(node.ranges, 45, 45);
          continue;
        }
        if (high < low) throw __ntsc_re_syntax_error(this.source, "Range out of order in character class");
        __ntsc_re_push_range(node.ranges, low, high);
      } else {
        __ntsc_re_push_range(node.ranges, low, low);
      }
    }
    if (this.done()) throw __ntsc_re_syntax_error(this.source, "Unterminated character class");
    this.position += 1;
    return node;
  }

  /** One class member: a code (returned) or a class escape (added to `ranges`, -1 returned). */
  classAtom(ranges: number[]): number {
    const code = this.codes[this.position]!;
    this.position += 1;
    if (code !== 92) return code;
    const escaped = this.parseEscape(true);
    if (escaped.kind === __NTSC_RE_CHAR) return escaped.code;
    const members = escaped.negated ? __ntsc_re_complement(escaped.ranges) : escaped.ranges;
    let index = 0;
    while (index < members.length) {
      __ntsc_array_push_native(ranges, members[index]!);
      index += 1;
    }
    return -1;
  }
}

function __ntsc_re_hex_digit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

// --- matcher ----------------------------------------------------------------------------

type __NtscRegExpContinuation = (position: number) => boolean;

function __ntsc_re_fold(code: number): number {
  if (code >= 65 && code <= 90) return code + 32;
  if (code >= 0xc0 && code <= 0xde && code !== 0xd7) return code + 32;
  return code;
}

function __ntsc_re_is_word(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || code === 95 || (code >= 97 && code <= 122);
}

function __ntsc_re_is_line_terminator(code: number): boolean {
  return code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
}

function __ntsc_re_class_has(node: __NtscRegExpNode, code: number, ignoreCase: boolean): boolean {
  const ranges = node.ranges;
  let found = false;
  let index = 0;
  while (index < ranges.length) {
    const low = ranges[index]!;
    const high = ranges[index + 1]!;
    if (code >= low && code <= high) {
      found = true;
      break;
    }
    if (ignoreCase) {
      const folded = __ntsc_re_fold(code), first = __ntsc_re_fold(low), last = __ntsc_re_fold(high);
      // An upper-case member range matches the lower-case input too.
      if (folded >= first && folded <= last || code >= 97 && code <= 122 && code - 32 >= low && code - 32 <= high) {
        found = true;
        break;
      }
    }
    index += 2;
  }
  if (!found && __ntsc_re_property_lookup !== null) found = __ntsc_re_property_lookup(ranges, code, ignoreCase);
  return found !== node.negated;
}

/** Whether the single-character node takes `code`. */
function __ntsc_re_takes(node: __NtscRegExpNode, code: number, ignoreCase: boolean): boolean {
  if (node.kind === __NTSC_RE_CHAR) return code === node.code || ignoreCase && __ntsc_re_fold(code) === __ntsc_re_fold(node.code);
  if (node.kind === __NTSC_RE_ANY) return node.negated || !__ntsc_re_is_line_terminator(code);
  return __ntsc_re_class_has(node, code, ignoreCase);
}

/** Whether one of the nodes takes `code`. */
function __ntsc_re_begins(first: __NtscRegExpNode[], code: number, ignoreCase: boolean): boolean {
  let at = 0;
  while (at < first.length) {
    if (__ntsc_re_takes(first[at]!, code, ignoreCase)) return true;
    at += 1;
  }
  return false;
}

class __NtscRegExpMatcher {
  codes: number[];
  ignoreCase: boolean;
  multiline: boolean;
  captures: number[];

  constructor(codes: number[], captureCount: number, ignoreCase: boolean, multiline: boolean) {
    this.codes = codes;
    this.ignoreCase = ignoreCase;
    this.multiline = multiline;
    this.captures = [];
    let index = 0;
    while (index < (captureCount + 1) * 2) {
      __ntsc_array_push_native(this.captures, -1);
      index += 1;
    }
  }

  /** As it was made: no group has taken part yet. */
  clear(): void {
    let index = 0;
    while (index < this.captures.length) {
      this.captures[index] = -1;
      index += 1;
    }
  }

  /** The first position at or after `from` whose character one of `first` takes, or -1. */
  firstFrom(first: __NtscRegExpNode[], from: number): number {
    let position = from;
    while (position < this.codes.length) {
      if (__ntsc_re_begins(first, this.codes[position]!, this.ignoreCase)) return position;
      position += 1;
    }
    return -1;
  }

  /** Whether the single-character node matches at `position`. */
  matchesChar(node: __NtscRegExpNode, position: number): boolean {
    return position < this.codes.length && __ntsc_re_takes(node, this.codes[position]!, this.ignoreCase);
  }

  sequence(nodes: __NtscRegExpNode[], index: number, position: number, k: __NtscRegExpContinuation): boolean {
    if (index >= nodes.length) return k(position);
    const node = nodes[index]!;
    const rest = (next: number): boolean => this.sequence(nodes, index + 1, next, k);
    return this.node(node, position, rest);
  }

  alternatives(list: __NtscRegExpNode[][], position: number, k: __NtscRegExpContinuation): boolean {
    let index = 0;
    while (index < list.length) {
      if (this.sequence(list[index]!, 0, position, k)) return true;
      index += 1;
    }
    return false;
  }

  node(node: __NtscRegExpNode, position: number, k: __NtscRegExpContinuation): boolean {
    const kind = node.kind;
    if (kind === __NTSC_RE_CHAR || kind === __NTSC_RE_ANY || kind === __NTSC_RE_CLASS) {
      return this.matchesChar(node, position) && k(position + 1);
    }
    if (kind === __NTSC_RE_START) {
      if (position === 0 || this.multiline && __ntsc_re_is_line_terminator(this.codes[position - 1]!)) return k(position);
      return false;
    }
    if (kind === __NTSC_RE_END) {
      if (position === this.codes.length || this.multiline && __ntsc_re_is_line_terminator(this.codes[position]!)) return k(position);
      return false;
    }
    if (kind === __NTSC_RE_WORD_BOUNDARY || kind === __NTSC_RE_NOT_WORD_BOUNDARY) {
      const before = position > 0 && __ntsc_re_is_word(this.codes[position - 1]!);
      const after = position < this.codes.length && __ntsc_re_is_word(this.codes[position]!);
      const boundary = before !== after;
      return (kind === __NTSC_RE_WORD_BOUNDARY ? boundary : !boundary) && k(position);
    }
    if (kind === __NTSC_RE_GROUP) {
      if (node.capture < 0) return this.alternatives(node.alternatives, position, k);
      const slot = node.capture * 2;
      const oldStart = this.captures[slot]!;
      const oldEnd = this.captures[slot + 1]!;
      const matched = this.alternatives(node.alternatives, position, (end: number): boolean => {
        const savedStart = this.captures[slot]!;
        const savedEnd = this.captures[slot + 1]!;
        this.captures[slot] = position;
        this.captures[slot + 1] = end;
        if (k(end)) return true;
        this.captures[slot] = savedStart;
        this.captures[slot + 1] = savedEnd;
        return false;
      });
      if (!matched) {
        this.captures[slot] = oldStart;
        this.captures[slot + 1] = oldEnd;
      }
      return matched;
    }
    if (kind === __NTSC_RE_REPEAT) return this.repeat(node, 0, position, -1, k);
    if (kind === __NTSC_RE_BACKREF) {
      const slot = node.capture * 2;
      const start = slot >= 0 && slot < this.captures.length ? this.captures[slot]! : -1;
      const end = slot >= 0 && slot < this.captures.length ? this.captures[slot + 1]! : -1;
      if (start < 0 || end < 0) return k(position);
      let index = 0;
      while (index < end - start) {
        if (position + index >= this.codes.length) return false;
        const left = this.codes[start + index]!;
        const right = this.codes[position + index]!;
        if (left !== right && !(this.ignoreCase && __ntsc_re_fold(left) === __ntsc_re_fold(right))) return false;
        index += 1;
      }
      return k(position + end - start);
    }
    if (kind === __NTSC_RE_LOOKAHEAD) {
      const saved = this.copyCaptures();
      const matched = this.alternatives(node.alternatives, position, (_end: number): boolean => true);
      if (node.negated) {
        this.restoreCaptures(saved);
        return !matched && k(position);
      }
      if (!matched) {
        this.restoreCaptures(saved);
        return false;
      }
      if (k(position)) return true;
      this.restoreCaptures(saved);
      return false;
    }
    // Lookbehind: some start at or before `position` whose match ends exactly there.
    const saved = this.copyCaptures();
    let found = false;
    let start = position;
    while (start >= 0 && !found) {
      found = this.alternatives(node.alternatives, start, (end: number): boolean => end === position);
      if (!found) start -= 1;
    }
    if (node.negated) {
      this.restoreCaptures(saved);
      return !found && k(position);
    }
    if (!found) {
      this.restoreCaptures(saved);
      return false;
    }
    if (k(position)) return true;
    this.restoreCaptures(saved);
    return false;
  }

  copyCaptures(): number[] {
    const out: number[] = [];
    let index = 0;
    while (index < this.captures.length) {
      __ntsc_array_push_native(out, this.captures[index]!);
      index += 1;
    }
    return out;
  }

  restoreCaptures(saved: number[]): void {
    let index = 0;
    while (index < saved.length) {
      this.captures[index] = saved[index]!;
      index += 1;
    }
  }

  repeat(node: __NtscRegExpNode, count: number, position: number, last: number, k: __NtscRegExpContinuation): boolean {
    const body = node.body!;
    // A single-character body: count the run, then try the lengths without recursion.
    if (body.kind === __NTSC_RE_CHAR || body.kind === __NTSC_RE_ANY || body.kind === __NTSC_RE_CLASS) {
      let run = 0;
      while (run < node.max && this.matchesChar(body, position + run)) run += 1;
      if (run < node.min) return false;
      if (node.greedy) {
        let length = run;
        while (length >= node.min) {
          if (k(position + length)) return true;
          length -= 1;
        }
        return false;
      }
      let length = node.min;
      while (length <= run) {
        if (k(position + length)) return true;
        length += 1;
      }
      return false;
    }
    if (count >= node.min && position === last) return false;
    const more = (): boolean => count < node.max &&
      this.node(body, position, (next: number): boolean => this.repeat(node, count + 1, next, position, k));
    if (count < node.min) return more();
    if (node.greedy) return more() || k(position);
    return k(position) || more();
  }
}

// --- RegExp ------------------------------------------------------------------------------

/** A pattern already read. Nothing changes it afterwards, so every RegExp of the same source and flags shares it. */
class __NtscRegExpProgram {
  source: string;
  given: string;
  flags: string;
  alternatives: __NtscRegExpNode[][];
  first: __NtscRegExpNode[];
  /** Every match is one character, one that `first` takes. */
  single: boolean;
  captureCount: number;
  names: string[];
  nameIndexes: number[];

  constructor(source: string, given: string) {
    let global = false, ignoreCase = false, multiline = false, dotAll = false, sticky = false, unicode = false, hasIndices = false;
    let index = 0;
    while (index < given.length) {
      const flag = given.charCodeAt(index);
      if (flag === 103 && !global) global = true;
      else if (flag === 105 && !ignoreCase) ignoreCase = true;
      else if (flag === 109 && !multiline) multiline = true;
      else if (flag === 115 && !dotAll) dotAll = true;
      else if (flag === 121 && !sticky) sticky = true;
      else if (flag === 117 && !unicode) unicode = true;
      else if (flag === 100 && !hasIndices) hasIndices = true;
      else throw new SyntaxError("Invalid flags supplied to RegExp constructor '" + given + "'");
      index += 1;
    }
    // Canonical flag order, as the flags getter gives.
    this.flags = (hasIndices ? "d" : "") + (global ? "g" : "") + (ignoreCase ? "i" : "") + (multiline ? "m" : "") +
      (dotAll ? "s" : "") + (unicode ? "u" : "") + (sticky ? "y" : "");
    this.source = source;
    this.given = given;
    const parser = new __NtscRegExpParser(source, unicode, dotAll);
    this.alternatives = parser.parseAlternatives();
    if (!parser.done()) throw __ntsc_re_syntax_error(source, "Unmatched ')'");
    this.captureCount = parser.captureCount;
    this.names = parser.names;
    this.nameIndexes = parser.nameIndexes;
    if (parser.pendingNames.length > 0) __ntsc_re_resolve_names(this.alternatives, parser);
    const first: __NtscRegExpNode[] = [];
    this.first = __ntsc_re_first(this.alternatives, first) ? first : [];
    let single = this.first.length > 0;
    for (const nodes of this.alternatives) {
      const kind = nodes[0]?.kind;
      if (nodes.length !== 1 || kind !== __NTSC_RE_CHAR && kind !== __NTSC_RE_ANY && kind !== __NTSC_RE_CLASS) single = false;
    }
    this.single = single;
  }
}

/** The last ones read, one for each place: a literal in a function is a new RegExp each time it runs, with the pattern read once. */
const __NTSC_RE_PROGRAMS = 32;
const __ntsc_re_programs: (__NtscRegExpProgram | undefined)[] = [];

function __ntsc_re_program(source: string, given: string): __NtscRegExpProgram {
  const size = source.length, place = size === 0 ? 0 : (size * 7 + source.charCodeAt(size - 1) + source.charCodeAt(size >> 1) * 3 + given.length) & (__NTSC_RE_PROGRAMS - 1);
  while (__ntsc_re_programs.length < __NTSC_RE_PROGRAMS) __ntsc_array_push_native(__ntsc_re_programs, undefined);
  const known = __ntsc_re_programs[place];
  if (known !== undefined && known.source === source && known.given === given) return known;
  const program = new __NtscRegExpProgram(source, given);
  __ntsc_re_programs[place] = program;
  return program;
}

export class __ntsc_RegExp {
  source: string;
  flags: string;
  global: boolean;
  ignoreCase: boolean;
  multiline: boolean;
  dotAll: boolean;
  sticky: boolean;
  unicode: boolean;
  hasIndices: boolean;
  lastIndex: number;
  __ntsc_regexp: boolean;
  __ntsc_alternatives: __NtscRegExpNode[][];
  /** What every match begins with; empty when that is not known. */
  __ntsc_first: __NtscRegExpNode[];
  __ntsc_single: boolean;
  __ntsc_capture_count: number;
  __ntsc_names: string[];
  __ntsc_name_indexes: number[];

  constructor(pattern?: string | __ntsc_RegExp, flagsArg?: string) {
    let source = "";
    let flags = flagsArg === undefined ? "" : "" + flagsArg;
    if (pattern instanceof __ntsc_RegExp) {
      source = pattern.source;
      if (flagsArg === undefined) flags = pattern.flags;
    } else if (pattern !== undefined) {
      source = "" + pattern;
    }
    const program = __ntsc_re_program(source, flags), canonical = program.flags;
    this.global = canonical.includes("g");
    this.ignoreCase = canonical.includes("i");
    this.multiline = canonical.includes("m");
    this.dotAll = canonical.includes("s");
    this.sticky = canonical.includes("y");
    this.unicode = canonical.includes("u");
    this.hasIndices = canonical.includes("d");
    this.flags = canonical;
    this.source = source.length === 0 ? "(?:)" : source;
    this.lastIndex = 0;
    this.__ntsc_regexp = true;
    this.__ntsc_alternatives = program.alternatives;
    this.__ntsc_first = program.first;
    this.__ntsc_single = program.single;
    this.__ntsc_capture_count = program.captureCount;
    this.__ntsc_names = program.names;
    this.__ntsc_name_indexes = program.nameIndexes;
  }

  /** Whether it is sure, reading TEXT where it is, that nothing in it begins a match. Asked before a subject is made of it. */
  __ntsc_misses(text: string): boolean {
    const first = this.__ntsc_first, ignoreCase = this.ignoreCase;
    if (first.length === 0 || (this.global || this.sticky) && this.lastIndex !== 0) return false;
    const bytes = text.byteLength;
    let index = 0;
    while (index < bytes) {
      let code = text.byteAt(index), size = 1;
      if (code >= 0x80) {
        const wide = __ntsc_re_wide(text, index, code);
        code = wide >> 3;
        size = wide & 7;
      }
      if (__ntsc_re_begins(first, code, ignoreCase)) return false;
      index += size;
    }
    return true;
  }

  /** The match at or after `start` (code point index), as capture positions, or null. */
  __ntsc_match_at(codes: number[], start: number): number[] | null {
    const matcher = new __NtscRegExpMatcher(codes, this.__ntsc_capture_count, this.ignoreCase, this.multiline), first = this.__ntsc_first;
    let from = start, end = -1;
    const accept = (position: number): boolean => {
      end = position;
      return true;
    };
    while (from <= codes.length) {
      if (first.length > 0) {
        // Where no match can begin nothing is tried, and nothing is allocated.
        const next = matcher.firstFrom(first, from);
        if (next < 0 || this.sticky && next !== from) return null;
        from = next;
      }
      if (from > start) matcher.clear();
      if (matcher.alternatives(this.__ntsc_alternatives, from, accept)) {
        matcher.captures[0] = from;
        matcher.captures[1] = end;
        return matcher.captures;
      }
      if (this.sticky) return null;
      from += 1;
    }
    return null;
  }

  exec(input: string): (string | undefined)[] | null {
    const text = "" + input, kept = __ntsc_re_kept;
    if (this.__ntsc_misses(text)) return null;
    const subject = kept !== undefined && kept.text === text ? kept : __ntsc_re_subject(text);
    const result = this.__ntsc_exec_in(subject);
    __ntsc_re_kept = result !== null && (this.global || this.sticky) ? subject : undefined;
    return result;
  }

  __ntsc_exec_in(subject: __NtscRegExpSubject): (string | undefined)[] | null {
    const { text, codes, offsets } = subject;
    const useLast = this.global || this.sticky;
    // The code point at lastIndex, which is in UTF-16 units.
    let startCode = 0;
    if (useLast) {
      if (this.lastIndex > text.length) {
        this.lastIndex = 0;
        return null;
      }
      startCode = __ntsc_re_code_at(offsets, this.lastIndex);
    }
    const captures = this.__ntsc_match_at(codes, startCode);
    if (captures === null) {
      if (useLast) this.lastIndex = 0;
      return null;
    }
    const result: (string | undefined)[] = [];
    let group = 0;
    while (group <= this.__ntsc_capture_count) {
      const start = captures[group * 2]!;
      const end = captures[group * 2 + 1]!;
      __ntsc_array_push_native(result, start < 0 || end < 0 ? undefined : text.slice(offsets[start]!, offsets[end]!));
      group += 1;
    }
    __ntsc_regexp_last_match_index = offsets[captures[0]!]!;
    const pairs = this.hasIndices ? __ntsc_mem_value_address_native(__ntsc_re_indices(captures, offsets, this.__ntsc_capture_count)) : 0;
    mem.writeUsize(__ntsc_mem_value_address_native(result), __NTSC_RE_LIST_FLAGS, pairs === 0 ? __ntsc_regexp_last_match_index * 8 + 1 : pairs);
    __ntsc_re_keep_groups(this, result, captures, offsets);
    __ntsc_regexp_last_match_end = offsets[captures[1]!]!;
    __ntsc_regexp_last_captures = captures;
    __ntsc_regexp_last_offsets = offsets;
    if (useLast) this.lastIndex = __ntsc_regexp_last_match_end;
    return result;
  }

  test(input: string): boolean {
    return this.exec(input) !== null;
  }

  toString(): string {
    return "/" + this.source + "/" + this.flags;
  }
}

/** The character nodes a match can begin with go to `out`. False when one of the alternatives may begin with something else, or with nothing. */
function __ntsc_re_first(list: __NtscRegExpNode[][], out: __NtscRegExpNode[]): boolean {
  for (const nodes of list) {
    if (nodes.length === 0) return false;
    let node = nodes[0]!;
    if (node.kind === __NTSC_RE_REPEAT && node.min > 0) node = node.body!;
    if (node.kind === __NTSC_RE_GROUP) {
      if (!__ntsc_re_first(node.alternatives, out)) return false;
    } else if (node.kind === __NTSC_RE_CHAR || node.kind === __NTSC_RE_ANY || node.kind === __NTSC_RE_CLASS) __ntsc_array_push_native(out, node);
    else return false;
  }
  return true;
}

/** Replaces the pending named back references (negative ids) by their capture numbers. */
function __ntsc_re_resolve_names(list: __NtscRegExpNode[][], parser: __NtscRegExpParser): void {
  let alternative = 0;
  while (alternative < list.length) {
    const nodes = list[alternative]!;
    let index = 0;
    while (index < nodes.length) {
      __ntsc_re_resolve_node(nodes[index]!, parser);
      index += 1;
    }
    alternative += 1;
  }
}

function __ntsc_re_resolve_node(node: __NtscRegExpNode, parser: __NtscRegExpParser): void {
  if (node.kind === __NTSC_RE_BACKREF && node.capture < 0 && node.min < 0) {
    const name = parser.pendingNames[-node.min - 1]!;
    let index = 0;
    while (index < parser.names.length) {
      if (parser.names[index] === name) node.capture = parser.nameIndexes[index]!;
      index += 1;
    }
  }
  if (node.body !== null) __ntsc_re_resolve_node(node.body, parser);
  if (node.alternatives.length > 0) __ntsc_re_resolve_names(node.alternatives, parser);
}

type __NtscRegExpIndices = ([number, number] | undefined)[];

/** Where a list keeps what it has besides its elements: 0, and in a match its index as a value or, with the flag d, its `indices`, which start with it. */
export const __NTSC_RE_LIST_FLAGS = 8;

export function __ntsc_re_indices(captures: number[], offsets: number[], groups: number): __NtscRegExpIndices {
  const pairs: __NtscRegExpIndices = [];
  for (let group = 0; group <= groups; group++) {
    const start = captures[group * 2]!, end = captures[group * 2 + 1]!;
    __ntsc_array_push_native(pairs, start < 0 || end < 0 ? undefined : [offsets[start]!, offsets[end]!]);
  }
  return pairs;
}

/** In a program that reads `m.groups` this call goes to `groups.ts`; the feature takes it out of the others. */
declare function __ntsc_re_keep_groups(regexp: __ntsc_RegExp, match: (string | undefined)[], captures: number[], offsets: number[]): void;

/** `m.indices`: undefined without the flag d, as in JavaScript. */
export function __ntsc_regexp_match_indices(match: (string | undefined)[]): __NtscRegExpIndices | undefined {
  const kept = mem.readUsize(__ntsc_mem_value_address_native(match), __NTSC_RE_LIST_FLAGS);
  if (kept % 8 !== 0 || kept === 0) return undefined;
  // The address becomes a value where a list keeps its elements.
  const out: (__NtscRegExpIndices | undefined)[] = [undefined];
  mem.writeUsize(mem.readUsize(__ntsc_mem_value_address_native(out), 40), 0, kept);
  return out[0];
}

/** `m.index`: undefined in what `match` gives with the flag g, as in JavaScript. */
export function __ntsc_regexp_match_index(match: (string | undefined)[]): number | undefined {
  const kept = mem.readUsize(__ntsc_mem_value_address_native(match), __NTSC_RE_LIST_FLAGS);
  return kept % 8 === 1 ? (kept - 1) / 8 : __ntsc_regexp_match_indices(match)?.[0]?.[0];
}

// The position of the last exec match (UTF-16 units) and its captures, for the string methods.
let __ntsc_regexp_last_match_index = 0;
let __ntsc_regexp_last_match_end = 0;
let __ntsc_regexp_last_captures!: number[];
let __ntsc_regexp_last_offsets!: number[];

// --- string methods with a RegExp argument ----------------------------------------------

function __ntsc_re_expand(replacement: string, match: (string | undefined)[], position: number, input: string, regexp: __ntsc_RegExp): string {
  let out = "";
  let index = 0;
  while (index < replacement.length) {
    const code = replacement.charCodeAt(index);
    if (code !== 36 || index + 1 >= replacement.length) {
      out = out + replacement.charAt(index);
      index += 1;
      continue;
    }
    const next = replacement.charCodeAt(index + 1);
    if (next === 36) {
      out = out + "$";
      index += 2;
    } else if (next === 38) {
      out = out + match[0]!;
      index += 2;
    } else if (next === 96) {
      out = out + input.slice(0, position);
      index += 2;
    } else if (next === 39) {
      out = out + input.slice(position + match[0]!.length);
      index += 2;
    } else if (next >= 48 && next <= 57) {
      let group = next - 48;
      let width = 2;
      if (index + 2 < replacement.length) {
        const second = replacement.charCodeAt(index + 2);
        if (second >= 48 && second <= 57 && group * 10 + (second - 48) < match.length) {
          group = group * 10 + (second - 48);
          width = 3;
        }
      }
      if (group > 0 && group < match.length) {
        const value = match[group];
        if (value !== undefined) out = out + value;
        index += width;
      } else {
        out = out + "$";
        index += 1;
      }
    } else if (next === 60 && regexp.__ntsc_names.length > 0) {
      const close = replacement.indexOf(">", index + 2);
      if (close < 0) {
        out = out + "$<";
        index += 2;
        continue;
      }
      const name = replacement.slice(index + 2, close);
      let named = 0;
      while (named < regexp.__ntsc_names.length) {
        if (regexp.__ntsc_names[named] === name) {
          const value = match[regexp.__ntsc_name_indexes[named]!];
          if (value !== undefined) out = out + value;
        }
        named += 1;
      }
      index = close + 1;
    } else {
      out = out + "$";
      index += 1;
    }
  }
  return out;
}

/** Every character that REGEXP, of one character a match, takes gives its place to REPLACEMENT, read where the text is. */
function __ntsc_re_swap(text: string, regexp: __ntsc_RegExp, replacement: string): string {
  const first = regexp.__ntsc_first, ignoreCase = regexp.ignoreCase, bytes = text.byteLength, out: string[] = [];
  let index = 0, from = 0;
  while (index < bytes) {
    let code = text.byteAt(index), size = 1;
    if (code >= 0x80) {
      const wide = __ntsc_re_wide(text, index, code);
      code = wide >> 3;
      size = wide & 7;
    }
    if (__ntsc_re_begins(first, code, ignoreCase)) {
      if (index > from) __ntsc_array_push_native(out, __ntsc_string_slice_native(text, from, index));
      if (replacement.length > 0) __ntsc_array_push_native(out, replacement);
      from = index + size;
    }
    index += size;
  }
  if (bytes > from) __ntsc_array_push_native(out, __ntsc_string_slice_native(text, from, bytes));
  return out.join("");
}

type __NtscRegExpReplacer = (...parts: unknown[]) => string;

export function __ntsc_regexp_string_replace(input: string, regexp: __ntsc_RegExp, replacement: string | __NtscRegExpReplacer, all?: boolean): string {
  if (all === true && !regexp.global) throw new TypeError("replaceAll must be called with a global RegExp");
  const text = "" + input;
  const global = regexp.global;
  if (global) regexp.lastIndex = 0;
  if (regexp.__ntsc_misses(text)) return text;
  if (global && !regexp.sticky && regexp.__ntsc_single && typeof replacement === "string" && !replacement.includes("$")) return __ntsc_re_swap(text, regexp, replacement);
  const subject = __ntsc_re_subject(text), out: string[] = [];
  let cursor = 0;
  for (;;) {
    const match = regexp.__ntsc_exec_in(subject);
    if (match === null) break;
    const position = __ntsc_regexp_last_match_index;
    const matchEnd = __ntsc_regexp_last_match_end;
    __ntsc_array_push_native(out, text.slice(cursor, position));
    if (typeof replacement === "function") {
      const parts: unknown[] = [];
      let group = 0;
      while (group < match.length) {
        __ntsc_array_push_native(parts, match[group]);
        group += 1;
      }
      __ntsc_array_push_native(parts, position);
      __ntsc_array_push_native(parts, text);
      __ntsc_array_push_native(out, "" + replacement(...parts));
    } else {
      __ntsc_array_push_native(out, __ntsc_re_expand("" + replacement, match, position, text, regexp));
    }
    cursor = matchEnd;
    if (!global) break;
    // An empty match moves on by one character.
    if (matchEnd === position) regexp.lastIndex = __ntsc_re_next_offset(text, matchEnd);
  }
  if (out.length === 0) return text;
  __ntsc_array_push_native(out, text.slice(cursor));
  return out.join("");
}

function __ntsc_re_next_offset(text: string, offset: number): number {
  const unit = text.charCodeAt(offset);
  // The two halves of a character outside the BMP go together, as in the matcher.
  return offset + (unit >= 0xd800 && unit <= 0xdbff && offset + 1 < text.length ? 2 : 1);
}

export function __ntsc_regexp_string_match(input: string, regexp: __ntsc_RegExp): (string | undefined)[] | null {
  const text = "" + input;
  if (!regexp.global) return regexp.exec(text);
  regexp.lastIndex = 0;
  if (regexp.__ntsc_misses(text)) return null;
  const subject = __ntsc_re_subject(text), all: (string | undefined)[] = [];
  for (;;) {
    const match = regexp.__ntsc_exec_in(subject);
    if (match === null) break;
    __ntsc_array_push_native(all, match[0]);
    if (__ntsc_regexp_last_match_end === __ntsc_regexp_last_match_index) regexp.lastIndex = __ntsc_re_next_offset(text, __ntsc_regexp_last_match_end);
  }
  return all.length > 0 ? all : null;
}

/** matchAll: every match array (an array, not an iterator: for...of reads it the same). */
export function __ntsc_regexp_string_match_all(input: string, regexp: __ntsc_RegExp): (string | undefined)[][] {
  if (!regexp.global) throw new TypeError("String.prototype.matchAll called with a non-global RegExp argument");
  const text = "" + input;
  const copy = new __ntsc_RegExp(regexp, regexp.flags);
  copy.lastIndex = regexp.lastIndex;
  if (copy.__ntsc_misses(text)) return [];
  const subject = __ntsc_re_subject(text), all: (string | undefined)[][] = [];
  for (;;) {
    const match = copy.__ntsc_exec_in(subject);
    if (match === null) break;
    __ntsc_array_push_native(all, match);
    if (__ntsc_regexp_last_match_end === __ntsc_regexp_last_match_index) copy.lastIndex = __ntsc_re_next_offset(text, __ntsc_regexp_last_match_end);
  }
  return all;
}

export function __ntsc_regexp_string_search(input: string, regexp: __ntsc_RegExp): number {
  const saved = regexp.lastIndex;
  regexp.lastIndex = 0;
  const copy = new __ntsc_RegExp(regexp.source, regexp.flags.replace("g", ""));
  const match = copy.exec("" + input);
  regexp.lastIndex = saved;
  return match === null ? -1 : __ntsc_regexp_last_match_index;
}

export function __ntsc_regexp_string_split(input: string, regexp: __ntsc_RegExp, limit?: number): string[] {
  // RegExp.prototype[Symbol.split] tries a sticky copy at every position: the same as the next match from there.
  const text = "" + input;
  const max = limit === undefined ? 4294967295 : limit;
  const out: string[] = [];
  if (max === 0) return out;
  const splitter = new __ntsc_RegExp(regexp.source, regexp.flags.replace("y", "").replace("g", "") + "g");
  if (text.length === 0) {
    if (splitter.exec(text) === null) __ntsc_array_push_native(out, text);
    return out;
  }
  if (splitter.__ntsc_misses(text)) return [text];
  const subject = __ntsc_re_subject(text), size = text.length;
  let p = 0;
  let q = 0;
  while (q < size) {
    splitter.lastIndex = q;
    const match = splitter.__ntsc_exec_in(subject);
    if (match === null) break;
    q = __ntsc_regexp_last_match_index;
    if (q >= size) break;
    const e = splitter.lastIndex < size ? splitter.lastIndex : size;
    if (e === p) {
      q = __ntsc_re_next_offset(text, q);
      continue;
    }
    __ntsc_array_push_native(out, text.slice(p, q));
    if (out.length === max) return out;
    p = e;
    let group = 1;
    while (group < match.length) {
      const value = match[group];
      __ntsc_array_push_native(out, value === undefined ? "" : value);
      if (out.length === max) return out;
      group += 1;
    }
    q = p;
  }
  __ntsc_array_push_native(out, text.slice(p));
  return out;
}

export { __ntsc_RegExp };
