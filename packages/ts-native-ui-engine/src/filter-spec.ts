// `filter` and `backdrop-filter` -> their functions, in the order they were written. The amounts are numbers; the lengths stay as text, since
// only the style knows its font and its window, until `ntuiWebFilterText` writes the same list with every length in px and every color told.
//
// A list with something that is not understood is `undefined`: the declaration is dropped, as a browser does. `url()`, that takes a filter
// from an SVG document, is not supported and falls there too.
import { mathProgramHasPercent, parseValue, splitSpaceTopLevel, type ParsedValue } from "@meedwire/ts-native-ui-css";

export const FILTER_BLUR = 0, FILTER_BRIGHTNESS = 1, FILTER_CONTRAST = 2, FILTER_SHADOW = 3, FILTER_GRAYSCALE = 4, FILTER_HUE = 5, FILTER_INVERT = 6, FILTER_OPACITY = 7;
export const FILTER_SATURATE = 8, FILTER_SEPIA = 9;
const names = ["blur", "brightness", "contrast", "drop-shadow", "grayscale", "hue-rotate", "invert", "opacity", "saturate", "sepia"];
// AMOUNT: 1 = all of it; degrees for `hue-rotate`. LENGTHS: that of a blur, or the two and the blur of a shadow. COLOR: "" = that of the text.
export interface FilterCall { kind: number; amount: number; lengths: string[]; color: string }
// Those that cannot go over 1.
function isPart(kind: number): boolean { return kind === FILTER_GRAYSCALE || kind === FILTER_INVERT || kind === FILTER_OPACITY || kind === FILTER_SEPIA; }
// The amount with which a function changes nothing.
export function filterNothing(kind: number): number { return kind === FILTER_BRIGHTNESS || kind === FILTER_CONTRAST || kind === FILTER_OPACITY || kind === FILTER_SATURATE ? 1 : 0; }

export function filterAmount(kind: number, amount: number): number {
  if (kind === FILTER_HUE) return amount;
  return amount < 0 ? 0 : amount > 1 && isPart(kind) ? 1 : amount;
}

// What a unit is worth, for a number that is an angle or a part. A sum may have several.
function plainNumbers(text: string, angle: boolean): string {
  let out = "", i = 0;
  while (i < text.length) {
    const from = i;
    while (i < text.length && isDigit(text.charCodeAt(i))) i += 1;
    if (i === from) { out += text.charAt(i); i += 1; continue; }
    const number = text.slice(from, i), unit = i;
    while (i < text.length && isLetter(text.charCodeAt(i))) i += 1;
    const name = text.slice(unit, i), worth = angle ? (name === "deg" ? 1 : name === "grad" ? 0.9 : name === "rad" ? 180 / Math.PI : name === "turn" ? 360 : 0) : name === "%" ? 0.01 : 0;
    if (name !== "" && worth === 0) return "";
    out += name === "" ? number : "(" + number + " * " + worth + ")";
  }
  return out;
}
function isDigit(code: number): boolean { return (code >= 48 && code <= 57) || code === 46; }
function isLetter(code: number): boolean { return (code >= 97 && code <= 122) || code === 37; }
function numberIn(text: string, angle: boolean): number {
  if (angle && text !== "0" && !isLetter(text.charCodeAt(text.length - 1)) && !text.endsWith(")")) return NaN;
  // The parser takes the sign of a number of its own, but not that of what is in parentheses.
  const less = text.startsWith("-"), plain = plainNumbers(less || text.startsWith("+") ? text.slice(1) : text, angle);
  if (plain === "") return NaN;
  const value = parseValue("opacity", "calc(" + plain + ")");
  return value.kind === "number" ? (less ? -value.value : value.value) : NaN;
}

function isLength(text: string): boolean {
  const value = parseValue("width", text);
  if (value.kind === "number") return value.value === 0;
  return value.kind === "length" && value.unit !== "%" && (value.unit !== "calc" || !mathProgramHasPercent(value.value));
}
function isColor(text: string): boolean { return text === "currentcolor" || parseValue("color", text).kind === "color"; }

function callOf(name: string, inside: string): FilterCall | undefined {
  const kind = names.indexOf(name), words = splitSpaceTopLevel(inside);
  if (kind < 0) return undefined;
  if (kind === FILTER_SHADOW) {
    const lengths: string[] = [];
    let color = "", last = -1;
    for (let i = 0; i < words.length; i++) {
      const word = words[i]!;
      if (isLength(word)) {
        // They go together: the color is before all of them or after.
        if (lengths.length > 0 && last !== i - 1) return undefined;
        lengths.push(word);
        last = i;
      } else if (color === "" && isColor(word)) color = word;
      else return undefined;
    }
    if (lengths.length < 2 || lengths.length > 3 || (lengths.length === 3 && lengths[2]!.startsWith("-"))) return undefined;
    if (lengths.length === 2) lengths.push("0px");
    return { kind, amount: 0, lengths, color: color === "currentcolor" ? "" : color };
  }
  if (kind === FILTER_BLUR) {
    if (words.length > 1 || (words.length === 1 && (!isLength(words[0]!) || words[0]!.startsWith("-")))) return undefined;
    return { kind, amount: 0, lengths: [words[0] ?? "0px"], color: "" };
  }
  const text = inside.trim();
  if (text === "") return { kind, amount: kind === FILTER_HUE ? 0 : 1, lengths: [], color: "" };
  const amount = numberIn(text, kind === FILTER_HUE);
  if (Number.isNaN(amount) || (kind !== FILTER_HUE && amount < 0 && !text.startsWith("calc("))) return undefined;
  return { kind, amount: filterAmount(kind, amount), lengths: [], color: "" };
}

// None for `none`; undefined for what is not a list of these functions.
export function ntuiWebFilterList(raw: string): FilterCall[] | undefined {
  const text = raw.trim().toLowerCase(), out: FilterCall[] = [];
  if (text === "" || text === "none") return text === "" ? undefined : out;
  let i = 0;
  while (i < text.length) {
    if (text.charCodeAt(i) <= 32) { i += 1; continue; }
    const open = text.indexOf("(", i);
    if (open < 0) return undefined;
    let end = open + 1, depth = 1;
    while (end < text.length && depth > 0) { const code = text.charCodeAt(end); depth += code === 40 ? 1 : code === 41 ? -1 : 0; end += 1; }
    if (depth > 0) return undefined;
    const call = callOf(text.slice(i, open), text.slice(open + 1, end - 1));
    if (call === undefined) return undefined;
    out.push(call);
    i = end;
  }
  return out;
}

function written(value: number): string { const rounded = Math.round(value * 100000) / 100000; return rounded === 0 ? "0" : "" + rounded; }
export function filterCallText(call: FilterCall): string {
  const inside = call.lengths.length > 0 ? call.lengths.join(" ") + (call.color === "" ? "" : " " + call.color) : written(call.amount) + (call.kind === FILTER_HUE ? "deg" : "");
  return names[call.kind]! + "(" + inside + ")";
}
// The list with its lengths in px and the color of the text where none was said. "" where there is no filter.
export function ntuiWebFilterText(raw: string, pixels: (v: ParsedValue) => number, ink: string): string {
  if (raw === "") return "";
  const list = ntuiWebFilterList(raw);
  if (list === undefined || list.length === 0) return "";
  return list.map((call) => {
    const lengths = call.lengths.map((text, i) => { const px = pixels(parseValue("width", text)); return written(px < 0 && (call.kind === FILTER_BLUR || i === 2) ? 0 : px) + "px"; });
    return filterCallText({ kind: call.kind, amount: call.amount, lengths, color: call.kind === FILTER_SHADOW && call.color === "" ? ink : call.color });
  }).join(" ");
}
