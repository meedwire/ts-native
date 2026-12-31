// The names that a font of icons shows as one drawing each: `home` with Material Icons. In the text that is measured and painted a name is one letter, a point
// of plane 16 that only that font has (`AppFontBake.words`), so nothing else knows of it. The face with this bit is the one that does it, as the one with
// TABULAR_FACE has other digits: a style that has no ligatures has the plain one. The program of an app with such a font calls `showIconWords`.
import { Map } from "native:map";
import { mem } from "native:mem";
import type { ParsedValue } from "@meedwire/ts-native-ui-css";
import { appFaceBake } from "../text/app-fonts";
import type { AppFontBake } from "../text/app-font-types";
import { TABULAR_FACE, WORD_FACE } from "../text/faces";
import { FACE_BYTES, faceTable, readyFace, setIconWords } from "./text";

const FIRST_POINT = 0x100000;
// LONGEST: how many letters the longest name that begins with this one has.
interface Known { bake: AppFontBake; letters: Map<string, string>; longest: Map<number, number> }
const known = new Map<number, Known>(), names = new Map<number, string>();
function wordsOf(face: number): Known | undefined {
  const id = face & (TABULAR_FACE - 1), bake = appFaceBake(id), before = known.get(id);
  if (bake === undefined || bake.words.length === 0) return undefined;
  if (before !== undefined && before.bake === bake) return before;
  const letters = new Map<string, string>(), longest = new Map<number, number>(), first = bake.points.length - bake.words.length;
  for (let i = 0; i < bake.words.length; i++) {
    const word = bake.words[i]!, point = bake.points[first + i]!;
    letters.set(word, String.fromCodePoint(point));
    names.set(point, word);
    longest.set(word.charCodeAt(0), Math.max(word.length, longest.get(word.charCodeAt(0)) ?? 0));
  }
  const made: Known = { bake, letters, longest };
  known.set(id, made);
  return made;
}

// What a style says of ligatures: `font-variant-ligatures`, and `font-feature-settings`, that is over it.
const OFF = 1, ASKED = 2, REFUSED = 4;
function wordIn(v: ParsedValue | undefined): string { return v !== undefined && (v.kind === "keyword" || v.kind === "string") ? v.value : ""; }
function ligatures(parent: number, said: ParsedValue | undefined, features: ParsedValue | undefined): number {
  const word = wordIn(said);
  let out = parent;
  if (word !== "" && word !== "inherit") out = (out & ~OFF) | (word === "none" || word === "no-common-ligatures" ? OFF : 0);
  if (features === undefined || wordIn(features) === "inherit") return out;
  // `"liga"`, with 1, 0, `on` or `off` after it.
  const first = wordIn(features.kind === "list" ? features.items[0] : features), next = features.kind === "list" ? features.items[1] : undefined;
  if (!first.includes("liga")) return out & OFF;
  return (out & OFF) | (first.endsWith("off") || wordIn(next) === "off" || (next !== undefined && (next.kind === "length" || next.kind === "number") && next.value === 0) ? REFUSED : ASKED);
}
// Space between the letters is one more reason not to have ligatures, unless they are asked for.
function faceOf(face: number, ligatures: number, spacing: number): number {
  const words = wordsOf(face);
  if (words === undefined) return face;
  const shown = words.bake.wordsAlways || (ligatures & ASKED) !== 0 || (ligatures === 0 && spacing === 0);
  if (!shown) return face;
  // Its letters are the same ones, in the same place.
  readyFace(face);
  const from = faceTable + face * FACE_BYTES, to = faceTable + (face | WORD_FACE) * FACE_BYTES;
  for (let i = 0; i < 16; i += 4) mem.writeI32(to, i, mem.readI32(from, i));
  return face | WORD_FACE;
}
// From the start, the longest name that fits.
function joined(text: string, face: number): string {
  const words = (face & WORD_FACE) === 0 ? undefined : wordsOf(face);
  if (words === undefined) return text;
  const whole = words.letters.get(text);
  if (whole !== undefined) return whole;
  let out = "", from = 0, i = 0;
  while (i < text.length) {
    let n = Math.min(words.longest.get(text.charCodeAt(i)) ?? 0, text.length - i), letter: string | undefined;
    while (n > 0 && letter === undefined) { letter = words.letters.get(text.slice(i, i + n)); if (letter === undefined) n -= 1; }
    if (letter === undefined) { i += 1; continue; }
    out += text.slice(from, i) + letter;
    i += n;
    from = i;
  }
  return from === 0 ? text : out + text.slice(from);
}
function apart(text: string): string {
  let out = "", some = false;
  for (const letter of text) {
    const point = letter.codePointAt(0) ?? 0, name = point < FIRST_POINT ? undefined : names.get(point);
    if (name !== undefined) some = true;
    out += name ?? letter;
  }
  return some ? out : text;
}
export function showIconWords(): void { setIconWords({ ligatures, faceOf, joined, apart }); }
