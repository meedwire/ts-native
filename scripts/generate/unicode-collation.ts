/**
 * The order of texts for `string.localeCompare`: the root collation of Unicode, which is the one of Portuguese and of English.
 *
 * JavaScript shows the answer of a comparison and not the weights behind it, so the weights come from the ICU of macOS (`/usr/lib/libicucore.dylib`,
 * read through `bun:ffi`), and this part of the generator runs only in Bun on a Mac. Nothing of that library goes to a program, only the table.
 * `verifyOrder` sorts every code point and every contraction by these weights and asks `Intl.Collator`, in Bun and in Node, about each neighbour.
 *
 * Numbers of the table, all in base 91 (see gen-unicode-tables.ts):
 *   sizes: runs, numbers of the expansions, styles, contractions; the ranks of `0` and of the first Han character, how many of those there are; digits
 *   styles: pairs of secondary rank (as a difference) and `case * 32 + tertiary rank`; the style 0 has none
 *   runs, from U+0000 to the last code point without a hole. The first number says what a code point of the run weighs:
 *     0 its own place after all the others (not assigned, private or half of a pair); how many code points follows
 *     1 an expansion, for one code point: how many weights, and each one as [style, rank as a difference]
 *     2 + 9 * style + 3 * size + jump: `size` is 0 for one code point, 1 when the rank grows with them and 2 when it is the same, and how many
 *       follows; `jump` is 0 for the rank of the last one, 1 for the next rank and 2 for another, which follows as a difference
 *   contractions, in runs of code points with the same value: [state as a difference, first code point as a difference, count, next state, weight]
 *   where the weight is 0 for nothing, 1 for "the second one goes before the first", or an expansion as above
 *   digits: where each run of ten decimal digits starts, as a difference
 * The Han characters have a rank by code point, and a second table, only read when two of them meet, has their order by radical and stroke. It starts
 * with how many runs and how many blocks there are and where each block starts, as a difference. A run is `6 * block + shape`: 0, 1 and 2 are one, two and three
 * characters from where the last run of the block ended; 3 is the same with the number of them; 4 is one character and the distance; 5 has both.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAST_POINT, pack, signed } from "./gen-unicode-tables.ts";

/** Primary, secondary and tertiary weight; the two high bits of the tertiary are the case. */
type Weight = readonly [primary: number, secondary: number, tertiary: number];

const HAN = /^\p{Unified_Ideograph}$/u, LOOSE = /^[\p{Cn}\p{Co}\p{Cs}]$/u, DIGIT = /^\p{Nd}$/u;
const TERTIARY = 0x3f3f;
const points = (text: string): number[] => [...text].map((letter) => letter.codePointAt(0)!);

interface Source { weights: (text: string) => Weight[]; contractions: string[] }

async function openIcu(): Promise<Source> {
  const { dlopen } = await import("bun:ffi");
  const { symbols: icu } = dlopen("/usr/lib/libicucore.dylib", {
    ucol_open: { args: ["ptr", "ptr"], returns: "ptr" },
    ucol_setAttribute: { args: ["ptr", "i32", "i32", "ptr"], returns: "void" },
    ucol_openElements: { args: ["ptr", "ptr", "i32", "ptr"], returns: "ptr" },
    ucol_setText: { args: ["ptr", "ptr", "i32", "ptr"], returns: "void" },
    ucol_next: { args: ["ptr", "ptr"], returns: "i32" },
    ucol_getContractionsAndExpansions: { args: ["ptr", "ptr", "ptr", "bool", "ptr"], returns: "void" },
    uset_openEmpty: { args: [], returns: "ptr" },
    uset_getItemCount: { args: ["ptr"], returns: "i32" },
    uset_getItem: { args: ["ptr", "i32", "ptr", "ptr", "ptr", "i32", "ptr"], returns: "i32" },
  });
  const error = new Int32Array(1);
  const units = (text: string): Uint16Array => Uint16Array.from({ length: text.length + 1 }, (_, i) => i < text.length ? text.charCodeAt(i) : 0);
  const check = (): void => { if (error[0]! > 0) throw new Error(`ICU error ${error[0]}`); };
  const collator = icu.ucol_open(Buffer.from("pt_BR\0"), error);
  check();
  const NORMALIZATION_MODE = 4, ON = 17;
  icu.ucol_setAttribute(collator, NORMALIZATION_MODE, ON, error);
  const elements = icu.ucol_openElements(collator, units(""), 0, error);
  check();
  const weights = (text: string): Weight[] => {
    const halves: number[] = [], out: Weight[] = [];
    icu.ucol_setText(elements, units(text), text.length, error);
    for (let half = icu.ucol_next(elements, error); half !== -1; half = icu.ucol_next(elements, error)) halves.push(half >>> 0);
    check();
    for (let i = 0; i < halves.length; i++) {
      const high = halves[i]!, next = halves[i + 1] ?? 0, low = (next & 0xc0) === 0xc0 ? next : 0;
      if (low !== 0) i++;
      const weight: Weight = [(high >>> 16) * 65536 + (low >>> 16), (high >>> 8 & 255) * 256 + (low >>> 8 & 255), (high & 255) * 256 + (low & 0x3f)];
      if (weight.some((part) => part !== 0)) out.push(weight);
    }
    return out;
  };
  const strings = icu.uset_openEmpty(), other = icu.uset_openEmpty();
  icu.ucol_getContractionsAndExpansions(collator, strings, other, true, error);
  check();
  const contractions: string[] = [], room = new Uint16Array(64), first = new Int32Array(1), last = new Int32Array(1);
  for (let i = 0; i < icu.uset_getItemCount(strings); i++) {
    const length = icu.uset_getItem(strings, i, first, last, room, room.length, error);
    contractions.push(String.fromCharCode(...room.subarray(0, length)));
  }
  return { weights, contractions };
}

const compareLists = (a: readonly number[], b: readonly number[]): number => {
  for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return a.length - b.length;
};

const CHECK = `const { readFileSync } = require("node:fs"), { compare } = new Intl.Collator("pt-BR");
let before = "", wrong = 0;
for (const line of readFileSync(process.argv[2], "utf8").split("\\n")) {
  const text = String.fromCodePoint(...line.slice(1).split(" ").map((code) => parseInt(code, 16)));
  if (before !== "" && Math.sign(compare(before, text)) !== (line[0] === "=" ? 0 : -1)) wrong++;
  before = text;
}
console.log(wrong);`;

/** Every code point and contraction in the order of the weights, neighbour by neighbour, against the collator of the two engines. */
function verifyOrder({ weights, contractions }: Source): void {
  const texts = [...contractions];
  for (let code = 0; code <= LAST_POINT; code++) if (code < 0xd800 || code > 0xdfff) texts.push(String.fromCodePoint(code));
  const sorted = texts.map((text) => {
    const list = weights(text);
    return { text, key: [...list.map((w) => w[0]).filter(Boolean), 0, ...list.map((w) => w[1]).filter(Boolean), 0, ...list.map((w) => w[2] & TERTIARY).filter(Boolean)] };
  }).sort((a, b) => compareLists(a.key, b.key));
  const lines = sorted.map(({ text, key }, i) => (i > 0 && compareLists(sorted[i - 1]!.key, key) === 0 ? "=" : "<") + points(text).map((code) => code.toString(16)).join(" "));
  const folder = mkdtempSync(join(tmpdir(), "collation-"));
  try {
    writeFileSync(join(folder, "order.txt"), lines.join("\n"));
    writeFileSync(join(folder, "check.cjs"), CHECK);
    for (const engine of ["bun", "node"]) {
      const run = spawnSync(engine, [join(folder, "check.cjs"), join(folder, "order.txt")], { encoding: "utf8" });
      if (run.stdout.trim() !== "0") throw new Error(`${engine} does not agree with the order of the table: ${run.stdout}${run.stderr}`);
      console.log(`${engine}: the order of ${lines.length} texts is the same`);
    }
  } finally { rmSync(folder, { recursive: true }); }
}

/** The tables: `weights`, the order of the Han characters, and the ranks and then the marks of the 256 letters of Latin-1. */
export async function collation(): Promise<{ weights: string; han: string; latin: string }> {
  const source = await openIcu(), { weights } = source;
  verifyOrder(source);

  // What decomposes is never looked up: any value does.
  const whole = (code: number): boolean => String.fromCodePoint(code).normalize("NFD") !== String.fromCodePoint(code);
  const list: (Weight[] | null | "loose")[] = [], han: number[] = [];
  for (let code = 0; code <= LAST_POINT; code++) {
    const letter = String.fromCodePoint(code);
    if (HAN.test(letter)) han.push(code);
    // U+FFFD and U+FFFF are the last ones of all, which the runtime knows.
    list.push(whole(code) ? null : code === 0xfffd || (LOOSE.test(letter) && code !== 0xfffe) ? "loose" : weights(letter));
  }
  const contractions = source.contractions.filter((text) => text.normalize("NFD") === text);

  // Ranks. One is left before `0` for the numbers of `numeric`; the Han characters take theirs by code point, and `han` has the order.
  const hanPrimary = new Map(han.map((code, index) => [weights(String.fromCodePoint(code))[0]![0], index]));
  const every = [...list.filter((entry) => entry !== null && entry !== "loose"), ...contractions.map(weights)].flat();
  const zero = weights("0")[0]![0], firstHan = Math.min(...hanPrimary.keys());
  const above = Math.max(...hanPrimary.keys());
  const primaries = [...new Set(every.map(([primary]) => primary).filter((primary) => primary > 0 && !hanPrimary.has(primary)))].sort((a, b) => a - b);
  if (primaries.some((primary) => primary > firstHan && primary < above)) throw new Error("something is among the Han characters");
  const ranks = new Map<number, number>([[0, 0]]);
  let rank = 1;
  for (const primary of primaries) {
    if (primary > firstHan) break;
    if (primary === zero) rank++;
    ranks.set(primary, rank++);
  }
  const hanRank = rank;
  for (const [primary, index] of hanPrimary) ranks.set(primary, hanRank + index);
  const late = primaries.filter((primary) => primary > above);
  if (late.length !== 1) throw new Error(`${late.map((primary) => primary.toString(16))} are weights after the Han characters`);
  ranks.set(late[0]!, hanRank + han.length);

  // Styles, the most used first. In each level 0 is nothing to compare.
  const secondaries = [...new Set([0, ...every.map((weight) => weight[1])])].sort((a, b) => a - b);
  const tertiaries = [...new Set([0, ...every.map((weight) => weight[2] & TERTIARY)])].sort((a, b) => a - b);
  if (tertiaries.length > 32) throw new Error("too many tertiary weights");
  const uses = new Map<number, number>([[0, Infinity]]);
  const styleKey = ([, secondary, tertiary]: Weight): number => secondaries.indexOf(secondary) * 128 + (tertiary >> 14) * 32 + tertiaries.indexOf(tertiary & TERTIARY);
  for (const weight of every) uses.set(styleKey(weight), (uses.get(styleKey(weight)) ?? 0) + 1);
  const styles = [...uses].sort((a, b) => b[1] - a[1]).map(([key]) => key), styleOf = new Map(styles.map((key, index) => [key, index]));
  if (styles.length > 512 || styles[1] !== styleKey(weights("a")[0]!)) throw new Error("the styles are not as the runtime expects");
  const coded = (entry: readonly Weight[]): { rank: number; style: number }[] => entry.map((weight) => ({ rank: ranks.get(weight[0])!, style: styleOf.get(styleKey(weight))! }));

  const styleNumbers: number[] = [];
  let near = 0;
  for (const key of styles) {
    styleNumbers.push(signed((key >> 7) - near), key & 127);
    near = key >> 7;
  }

  const runNumbers: number[] = [];
  let runs = 0, expanded = 0;
  near = 0;
  const expansion = (entry: { rank: number; style: number }[]): number[] => {
    expanded += entry.length + 1;
    return [entry.length, ...entry.flatMap(({ rank: to, style }) => {
      const step = signed(to - near);
      near = to;
      return [style, step];
    })];
  };
  for (let code = 0; code <= LAST_POINT;) {
    const start = code, first = list[code] ?? "loose";
    runs++;
    if (first === "loose") {
      while (code <= LAST_POINT && (list[code] === "loose" || list[code] === null)) code++;
      runNumbers.push(0, code - start);
      continue;
    }
    const entry = coded(first);
    if (entry.length > 1) {
      code++;
      runNumbers.push(1, ...expansion(entry));
      continue;
    }
    const { rank: from, style } = entry[0] ?? { rank: 0, style: 0 };
    const reach = (step: number): number => {
      let end = start + 1;
      while (end <= LAST_POINT) {
        const next = list[end];
        if (next === "loose") break;
        if (next !== null) {
          const [one, more] = coded(next!);
          if (more !== undefined || (one?.rank ?? 0) !== from + (end - start) * step || (one?.style ?? 0) !== style) break;
        }
        end++;
      }
      return end;
    };
    const same = reach(0), next = reach(1), flat = same > next, jump = from === near ? 0 : from === near + 1 ? 1 : 2;
    code = flat ? same : next;
    const count = code - start;
    runNumbers.push(2 + 9 * style + (count === 1 ? 0 : flat ? 6 : 3) + jump);
    if (count > 1) runNumbers.push(count);
    if (jump === 2) runNumbers.push(signed(from - near));
    near = flat ? from : from + code - start - 1;
  }

  // Contractions as states: the state 0 is before the first code point.
  interface Step { code: number; next: number; text: string }
  const states: Step[][] = [[]], prefixes = new Map<string, number>([["", 0]]);
  const reached = new Set(contractions);
  for (const text of contractions) {
    const letters = [...text];
    letters.forEach((letter, i) => {
      const before = letters.slice(0, i).join(""), now = before + letter;
      let from = prefixes.get(before);
      if (from === undefined) prefixes.set(before, from = states.push([]) - 1);
      if (i > 0) { const parent = prefixes.get(letters.slice(0, i - 1).join(""))!; states[parent]!.find((step) => step.text === before)!.next = from; }
      if (!states[from]!.some((step) => step.text === now)) states[from]!.push({ code: letter.codePointAt(0)!, next: 0, text: now });
    });
  }
  const contractionNumbers: number[] = [];
  let contractionRuns = 0, stateBefore = 0, codeBefore = 0;
  states.forEach((steps, state) => {
    steps.sort((a, b) => a.code - b.code);
    for (let i = 0; i < steps.length;) {
      const { code, next, text } = steps[i]!, letters = [...text];
      const swaps = (one: string): boolean => {
        const [head, tail, more] = [...one];
        return reached.has(one) && more === undefined && JSON.stringify(weights(one)) === JSON.stringify([...weights(tail!), ...weights(head!)]);
      };
      let count = 1;
      if (letters.length === 2 && swaps(text)) while (steps[i + count]?.code === code + count && steps[i + count]!.next === next && swaps(steps[i + count]!.text)) count++;
      if (stateBefore !== state) codeBefore = 0;
      contractionNumbers.push(state - stateBefore, code - codeBefore, count, next);
      stateBefore = state;
      codeBefore = code;
      if (!reached.has(text)) contractionNumbers.push(0);
      else if (letters.length === 2 && swaps(text)) contractionNumbers.push(1);
      else contractionNumbers.push(...((entry) => [entry.length + 1, ...expansion(entry).slice(1)])(coded(weights(text))));
      contractionRuns++;
      i += count;
    }
  });

  const digits: number[] = [];
  for (let code = 0; code <= LAST_POINT; code++) if (DIGIT.test(String.fromCodePoint(code)) && weights(String.fromCodePoint(code))[0]![0] === zero) digits.push(code);
  for (const code of digits) for (let i = 0; i < 10; i++) if (!DIGIT.test(String.fromCodePoint(code + i))) throw new Error(`digits of U+${code.toString(16)}`);

  const hanOrder = [...hanPrimary].sort(([a], [b]) => a - b).map(([, index]) => index);
  const hanNumbers: number[] = [];
  const hanRuns: [number, number][] = [];
  for (const index of hanOrder) {
    const last = hanRuns.at(-1);
    if (last !== undefined && last[0] + last[1] === index) last[1]++;
    else hanRuns.push([index, 1]);
  }
  // Each of the blocks of Han is read in order most of the time, so a run is told by its block and how far it is from the last one of that block.
  const blocks: number[] = [];
  han.forEach((code, index) => { if (index === 0 || han[index - 1] !== code - 1) blocks.push(index); });
  const wide = blocks.filter((start, i) => (blocks[i + 1] ?? han.length) - start > 100), at = [...wide];
  if (wide.length * 6 > 60) throw new Error("too many blocks of Han characters");
  hanNumbers.push(hanRuns.length, wide.length, ...wide.map((start, i) => start - (wide[i - 1] ?? 0)));
  for (const [index, count] of hanRuns) {
    const block = Math.max(0, wide.findLastIndex((start) => start <= index)), jump = index - at[block]!;
    hanNumbers.push(block * 6 + (jump === 0 ? Math.min(count, 4) - 1 : count === 1 ? 4 : 5));
    if (jump === 0 ? count > 3 : count > 1) hanNumbers.push(count);
    if (jump !== 0) hanNumbers.push(signed(jump));
    at[block] = index + count;
  }

  // Latin-1: a letter with one primary weight and at most one accent. The rank among them, and `accent * 8 + case * 4 + tertiary` (up to 127).
  const plain = weights("a")[0]!, shapeOrder = [..."aAª"].map((letter) => weights(letter)[0]![2] & TERTIARY).sort((a, b) => a - b);
  const simple: { code: number; primary: number; accent: number; style: number }[] = [];
  const accents = new Set<number>([0]);
  for (let code = 0; code < 256; code++) {
    if (code === 0xb7) continue;
    const [base, mark, more] = weights(String.fromCodePoint(code));
    if (base === undefined || more !== undefined || base[0] === 0 || base[1] !== plain[1]) continue;
    if (!shapeOrder.includes(base[2] & TERTIARY)) continue;
    if (mark !== undefined && (mark[0] !== 0 || mark[2] !== plain[2])) continue;
    simple.push({ code, primary: base[0], accent: mark?.[1] ?? 0, style: base[2] });
    accents.add(mark?.[1] ?? 0);
  }
  const order = [...new Set(simple.map(({ primary }) => primary))].sort((a, b) => a - b), accentOrder = [...accents].sort((a, b) => a - b);
  if (order.length > 125 || accentOrder.length > 16) throw new Error(`Latin-1 does not fit: ${order.length} ${accentOrder.length}`);
  if (contractions.some((text) => points(text)[0]! < 256 && !/^[lL]\u00b7$/.test(text))) throw new Error("a contraction starts in Latin-1");
  const latin = Array<number>(256).fill(127), marks = Array<number>(256).fill(127);
  for (const { code, primary, accent, style } of simple) {
    latin[code] = order.indexOf(primary) + 1;
    marks[code] = accentOrder.indexOf(accent) * 8 + (style >> 14 > 0 ? 4 : 0) + shapeOrder.indexOf(style & TERTIARY) + 1;
    if ((style >> 14) === 1 || marks[code]! > 126) throw new Error(`Latin-1 style of U+${code.toString(16)}`);
  }

  return {
    weights: pack([runs, expanded, styles.length, contractionRuns, ranks.get(zero)!, hanRank, han.length, digits.length, ...styleNumbers, ...runNumbers, ...contractionNumbers,
      ...digits.map((code, i) => code - (digits[i - 1] ?? 0))]),
    han: pack(hanNumbers), latin: String.fromCharCode(...latin, ...marks),
  };
}
