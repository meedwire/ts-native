/**
 * The Unicode tables of the runtime: `toLowerCase` and `toUpperCase`, `normalize`, `localeCompare` and `\p{…}`. Everything comes from the ICU this machine
 * already has; nothing is downloaded.
 *
 *   bun run scripts/generate/gen-unicode-tables.ts
 *
 * All but the order of texts is measured through JavaScript, in Bun and again in Node, and the two must agree in every code point. A collator does
 * not show its weights to JavaScript, so those come from the ICU of macOS through `bun:ffi` (`unicode-collation.ts`; the generator runs only on a
 * Mac), and are then checked against `Intl.Collator` of Bun and of Node. A difference in any of these steps stops the generator.
 *
 * A table is a text of printable ASCII, so it stays in the read-only part of the program and costs no heap. A number takes one digit (0 to 59),
 * two (to 2334), three (to 41404) or four, in base 91: the character of digit `d` is `35 + d`, and 92 (`\`) is jumped. The reader is
 * `features/string/runtime/packed.ts`.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const LAST_POINT = 0x10ffff;
const HANGUL = 0xac00, HANGUL_END = 0xd7a3;

export function digit(value: number): string {
  return String.fromCharCode(value + 35 + (value >= 57 ? 1 : 0));
}

export function pack(numbers: readonly number[]): string {
  let out = "";
  for (const value of numbers) {
    if (!Number.isInteger(value) || value < 0) throw new Error(`not a whole number: ${value}`);
    const low = digit(value % 91), middle = digit(Math.floor(value / 91) % 91), high = Math.floor(value / 8281);
    if (value < 60) out += digit(value);
    else if (value < 60 + 25 * 91) out += digit(60 + Math.floor((value - 60) / 91)) + digit((value - 60) % 91);
    else if (value < 5 * 8281) out += digit(85 + high) + middle + low;
    else if (high < 91) out += digit(90) + digit(high) + middle + low;
    else throw new Error(`too big for the table: ${value}`);
  }
  return out;
}

/** A difference that can be negative. */
export const signed = (value: number): number => value < 0 ? -2 * value - 1 : 2 * value;

const codes = (text: string): number[] => [...text].map((letter) => letter.codePointAt(0)!);
const isHalf = (code: number): boolean => code >= 0xd800 && code <= 0xdfff;

interface Mapping { code: number; to: number[] }

/** Runs of [gap, count, length, first, rest…]: when the length is 1 the target of each code point is one more than the one before. */
export function packMappings(list: readonly Mapping[]): string {
  const runs: { first: number; count: number; to: number[] }[] = [];
  for (const { code, to } of list) {
    const last = runs.at(-1);
    if (last !== undefined && to.length === 1 && last.to.length === 1 && code === last.first + last.count && to[0] === last.to[0]! + last.count) last.count += 1;
    else runs.push({ first: code, count: 1, to });
  }
  const numbers: number[] = [runs.length, runs.reduce((sum, run) => sum + run.to.length, 0)];
  let next = 0, near = 0;
  for (const { first, count, to } of runs) {
    // A run of one is the common case: count and length go in one digit.
    numbers.push(first - next, count === 1 ? to.length : 30 + Math.min(count, 29));
    if (count > 28) numbers.push(count);
    for (const code of to) {
      numbers.push(signed(code - near));
      near = code;
    }
    next = first + count;
  }
  return pack(numbers);
}

/** `value` in `size` digits of base 64, the character of digit `d` being `48 + d`: a record of these is read in its place, with nothing laid out. */
function fixed(value: number, size: number): string {
  if (!Number.isInteger(value) || value < 0 || value >= 64 ** size) throw new Error(`does not fit in ${size} digits: ${value}`);
  let out = "";
  for (let rest = value, left = size; left > 0; left--, rest = Math.floor(rest / 64)) out = String.fromCharCode(48 + rest % 64) + out;
  return out;
}

/**
 * One case past ASCII: runs of 9 digits, in order. The first code point (3), the last one less the first, twice, plus 1 when only every other one is in the run (2),
 * how far its target is, plus 0x10000 (3), and which of `more` comes after the target, 0 for none (1). Each of `more` has two code points (3 and 3); 0 is none.
 */
function caseRuns(change: (letter: string) => string, more: string[]): string {
  const runs: { first: number; last: number; step: number; distance: number; rest: number }[] = [];
  for (let code = 0x80; code <= LAST_POINT; code++) {
    if (isHalf(code)) continue;
    const letter = String.fromCodePoint(code), target = change(letter);
    if (target === letter) continue;
    const [head, second = 0, third = 0, ...others] = codes(target);
    if (head === undefined || others.length > 0) throw new Error(`unexpected case of ${code.toString(16)}`);
    const text = fixed(second, 3) + fixed(third, 3), distance = head - code + 0x10000, last = runs.at(-1);
    if (second !== 0 && !more.includes(text)) more.push(text);
    const rest = second === 0 ? 0 : more.indexOf(text) + 1;
    if (last !== undefined && last.distance === distance && last.rest === rest) {
      const step = last.last === last.first ? code - last.last : last.step;
      if (step <= 2 && last.last + step === code) {
        last.step = step;
        last.last = code;
        continue;
      }
    }
    runs.push({ first: code, last: code, step: 1, distance, rest });
  }
  return runs.map(({ first, last, step, distance, rest }) => fixed(first, 3) + fixed((last - first) * 2 + step - 1, 2) + fixed(distance, 3) + fixed(rest, 1)).join("");
}

/**
 * What a letter next to a capital sigma is to it: nothing (0), ignored (1) or a letter (2). The sizes of the runs from 0 on, whose kinds go 0, 1, 2, 0…, some of
 * them empty. Private use is nothing: the ICU of macOS ignores some of Apple's.
 */
function sigmaRuns(): number[] {
  const sizes: number[] = [0];
  for (let code = 0; code <= LAST_POINT; code++) {
    const letter = String.fromCodePoint(code), ends = (text: string): boolean => text.toLowerCase().endsWith("\u03c2");
    const kind = isHalf(code) || /\p{Co}/u.test(letter) || !ends(`a${letter}\u03a3`) ? 0 : ends(`${letter}\u03a3`) ? 2 : 1;
    // A run as long as the table takes in four digits; only planes without letters are longer.
    if (sizes.at(-1)! === 0x80000) sizes.push(0);
    while ((sizes.length - 1) % 3 !== kind) sizes.push(0);
    sizes[sizes.length - 1]! += 1;
  }
  return sizes;
}

/** What Unicode says of each code point, as the running engine tells it. */
function measure(): Record<string, string> {
  const canonical: Mapping[] = [], compat: Mapping[] = [], classes: [number, number][] = [];
  const marks: number[] = [];
  for (let code = 0; code <= LAST_POINT; code++) {
    if (isHalf(code) || (code >= HANGUL && code <= HANGUL_END)) continue;
    const letter = String.fromCodePoint(code), full = letter.normalize("NFD");
    if (/\p{M}/u.test(letter)) marks.push(code);
    if (full !== letter) {
      // One step: the last code point apart, when the rest is a character of its own.
      const parts = codes(full), head = String.fromCodePoint(...parts.slice(0, -1)).normalize("NFC");
      canonical.push({ code, to: parts.length < 3 ? parts : [...codes(head), parts.at(-1)!] });
      continue;
    }
    const loose = letter.normalize("NFKD");
    if (loose !== letter) compat.push({ code, to: codes(loose) });
  }

  // The combining class is not in JavaScript, but the order that NFD gives to two marks is. Marks that never change places have class 0.
  const moves = (left: number, right: number): boolean => {
    const pair = String.fromCodePoint(left, right);
    return pair.normalize("NFD") !== String.fromCodePoint(left).normalize("NFD") + String.fromCodePoint(right).normalize("NFD");
  };
  // U+0334 has the first class (1) and U+0345 the last one (240).
  const ordered = marks.filter((mark) => String.fromCodePoint(mark).normalize("NFD") === String.fromCodePoint(mark))
    .filter((mark) => mark === 0x334 || mark === 0x345 || moves(mark, 0x334) || moves(0x345, mark));
  const groups: number[][] = [];
  for (const mark of ordered) {
    const same = groups.find(([first]) => !moves(first!, mark) && !moves(mark, first!));
    if (same === undefined) groups.push([mark]);
    else same.push(mark);
  }
  groups.sort(([a], [b]) => moves(a!, b!) ? 1 : -1);
  groups.forEach((group, index) => { for (const mark of group) classes.push([mark, index + 1]); });
  classes.sort(([a], [b]) => a - b);
  const classRuns: { first: number; count: number; group: number }[] = [];
  for (const [code, group] of classes) {
    const last = classRuns.at(-1);
    if (last !== undefined && last.group === group && last.first + last.count === code) last.count += 1;
    else classRuns.push({ first: code, count: 1, group });
  }
  const classNumbers: number[] = [classRuns.length];
  let next = 0;
  for (const { first, count, group } of classRuns) {
    classNumbers.push(first - next, count, group);
    next = first + count;
  }

  // A pair that NFC does not put back together, by its place in the canonical table.
  const apart: number[] = [];
  let before = 0;
  canonical.forEach(({ code, to }, index) => {
    if (to.length !== 2 || String.fromCodePoint(...to).normalize("NFC") === String.fromCodePoint(code)) return;
    apart.push(index - before);
    before = index;
  });

  const categories = ["Lu", "Ll", "Lt", "Lm", "Lo", "Mn", "Mc", "Me", "Nd", "Nl", "No", "Pc", "Pd", "Ps", "Pe", "Pi", "Pf", "Po", "Sm", "Sc", "Sk", "So",
    "Zs", "Zl", "Zp", "Cc", "Cf", "Cs", "Co", "Cn"];
  const tests = categories.map((name) => new RegExp(`^\\p{${name}}$`, "u"));
  const kinds: number[] = [];
  let kind = -1, count = 0, kindRuns = 0;
  const pictures: number[] = [];
  let picture = false, pictureFrom = 0;
  for (let code = 0; code <= LAST_POINT + 1; code++) {
    const letter = code > LAST_POINT ? "" : String.fromCodePoint(code);
    const now = kind >= 0 && tests[kind]!.test(letter) ? kind : tests.findIndex((test) => test.test(letter));
    if (now !== kind) {
      if (kind >= 0) {
        kinds.push(...(count <= 2 ? [kind + 30 * (count - 1)] : [60 + kind, count]));
        kindRuns += 1;
      }
      kind = now;
      count = 0;
    }
    count += 1;
    const isPicture = /^\p{Extended_Pictographic}$/u.test(letter);
    if (isPicture !== picture) {
      pictures.push(code - pictureFrom);
      picture = isPicture;
      pictureFrom = code;
    }
  }

  // The letters that are one and the same when the case does not matter (simple folding, the flags `iu`), as [letter, the others…].
  const folds: number[] = [];
  const families = new Map<number, number[]>();
  for (let code = 0; code <= LAST_POINT; code++) {
    if (isHalf(code)) continue;
    const letter = String.fromCodePoint(code);
    if (!/\p{Changes_When_Casemapped}/u.test(letter) && !/\p{Changes_When_Casefolded}/u.test(letter)) continue;
    const same = new RegExp(`^\\u{${code.toString(16)}}$`, "iu");
    const near = new Set([code, ...[letter.toLowerCase(), letter.toUpperCase(), letter.toUpperCase().toLowerCase(), letter.toLowerCase().toUpperCase()]
      .flatMap((other) => [...other].length === 1 ? codes(other) : [])]);
    const family = [...near].filter((other) => same.test(String.fromCodePoint(other)));
    if (family.length > 1) families.set(code, family);
  }
  const joined = new Map<number, Set<number>>();
  for (const [code, family] of families) {
    const set = family.map((member) => joined.get(member)).find((one) => one !== undefined) ?? new Set<number>();
    for (const member of [code, ...family]) {
      for (const other of joined.get(member) ?? [member]) set.add(other);
      for (const other of set) joined.set(other, set);
    }
  }
  const sets = [...new Set(joined.values())].map((set) => [...set].sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);
  let from = 0;
  // Runs of pairs with the same distance, on every letter or on every other one: [gap, step and count, distance]; the rest as sets of three or four.
  const pairs = sets.filter((set) => set.length === 2), many = sets.filter((set) => set.length > 2);
  const pairRuns: { first: number; count: number; step: number; distance: number }[] = [];
  for (const [low, high] of pairs) {
    if (low === undefined || high === undefined) continue;
    const last = pairRuns.at(-1);
    if (last !== undefined && last.distance === high - low) {
      const step = last.count === 1 ? low - last.first : last.step;
      if ((step === 1 || step === 2) && last.first + last.count * step === low) {
        last.step = step;
        last.count += 1;
        continue;
      }
    }
    pairRuns.push({ first: low, count: 1, step: 1, distance: high - low });
  }
  for (const { first, count: size, step, distance } of pairRuns) {
    folds.push(first - from, size * 2 + step - 1, distance);
    from = first;
  }
  for (const set of many) folds.push(set.length, ...set);

  // How many runs of a category, places where a picture starts or ends, runs of pairs and numbers of the sets there are; then each of them.
  const properties = [kindRuns, pictures.length, pairRuns.length, many.length + many.flat().length, ...kinds, ...pictures, ...folds];

  const more: string[] = [];
  const upper = caseRuns((letter) => letter.toUpperCase(), more), lower = caseRuns((letter) => letter.toLowerCase(), more);

  return {
    upper, lower, more: more.join(""), sigma: pack(sigmaRuns()),
    canonical: packMappings(canonical), apart: pack([apart.length, ...apart]), classes: pack(classNumbers), compat: packMappings(compat),
    properties: pack(properties),
  };
}

const HERE = fileURLToPath(import.meta.url);

function write(path: string, doc: string, tables: Record<string, string>): void {
  const target = join(HERE, "../../../packages/ts-native-compiler/src/features", path);
  let out = `/**\n * ${doc}\n * Unicode ${process.versions.unicode}. Made by scripts/generate/gen-unicode-tables.ts, which explains the format; do not edit by hand.\n * From data of Unicode, Inc. (LICENSE-Unicode.txt in features/string/runtime).\n */\n`;
  for (const [name, table] of Object.entries(tables)) out += `export const ${name} =\n  ${JSON.stringify(table).replaceAll("\x7f", "\\u007f")};\n`;
  writeFileSync(target, out);
  console.log(path, Object.entries(tables).map(([name, table]) => `${name} ${table.length}`).join(", "));
}

if (process.argv.includes("--measure")) {
  process.stdout.write(JSON.stringify({ unicode: process.versions.unicode, tables: measure() }));
} else if (process.argv[1] === HERE) {
  const tables = measure(), { collation } = await import("./unicode-collation.ts");
  const node = spawnSync("node", ["--experimental-strip-types", "--no-warnings", HERE, "--measure"], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (node.status !== 0) throw new Error(node.stderr);
  if (node.stdout !== JSON.stringify({ unicode: process.versions.unicode, tables })) throw new Error("Node and Bun do not agree on Unicode: use the same version in both");
  write("string/runtime/unicode-case.ts", "The two cases of the letters past ASCII, and what is around a sigma that ends a word.", {
    __NTSC_CASE_UPPER: tables.upper!, __NTSC_CASE_LOWER: tables.lower!, __NTSC_CASE_MORE: tables.more!, __NTSC_CASE_SIGMA: tables.sigma!,
  });
  write("string/runtime/unicode-canonical.ts", "Canonical decomposition, combining classes and the pairs that NFC keeps apart.", {
    __NTSC_UNICODE_CANONICAL: tables.canonical!, __NTSC_UNICODE_APART: tables.apart!, __NTSC_UNICODE_CLASSES: tables.classes!,
  });
  write("string/runtime/unicode-compat.ts", "Compatibility decomposition, whole.", { __NTSC_UNICODE_COMPAT: tables.compat! });
  const { weights, han, latin } = await collation();
  write("string/runtime/unicode-collation.ts", "The order of texts, by the root collation, with the weights of the ICU of macOS (see scripts/generate/unicode-collation.ts).", {
    __NTSC_COLLATION_WEIGHTS: weights, __NTSC_COLLATION_HAN: han, __NTSC_COLLATION_LATIN: latin,
  });
  write("regexp/runtime/unicode-properties.ts", "General category, Extended_Pictographic and the letters of the same case family.", { __NTSC_UNICODE_PROPERTIES: tables.properties! });
}
