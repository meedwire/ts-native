import type { Declaration } from "../types";
import { createDeclaration } from "../stylesheet/declarations";
import { splitSpaceTopLevel, splitTopLevel } from "../utils/split";
import { isGeneralWord, lower, startsWithIgnoreCase, trim } from "../utils/string";
import { parseColor } from "./parse-color";
import { parseValue } from "./parse-value";

// The `background` shorthand: every longhand of it, one value per layer, and the color, that comes from the last layer.
// `background-attachment` is read and left out: nothing is painted fixed to the window.

export function isBackgroundImageToken(token: string): boolean {
  return (
    startsWithIgnoreCase(token, 0, "linear-gradient(") ||
    startsWithIgnoreCase(token, 0, "radial-gradient(") ||
    startsWithIgnoreCase(token, 0, "repeating-linear-gradient(") ||
    startsWithIgnoreCase(token, 0, "repeating-radial-gradient(") ||
    startsWithIgnoreCase(token, 0, "conic-gradient(") ||
    startsWithIgnoreCase(token, 0, "repeating-conic-gradient(") ||
    startsWithIgnoreCase(token, 0, "url(") ||
    startsWithIgnoreCase(token, 0, "image-set(") ||
    lower(token) === "none"
  );
}

function isRepeatWord(word: string): boolean {
  return word === "repeat" || word === "repeat-x" || word === "repeat-y" || word === "no-repeat" || word === "space" || word === "round";
}
function isBoxWord(word: string): boolean { return word === "border-box" || word === "padding-box" || word === "content-box" || word === "text"; }
// Where the bar of a token is, out of its functions; -1 = there is none.
function barOf(token: string): number {
  let depth = 0;
  for (let i = 0; i < token.length; i += 1) {
    const code = token.charCodeAt(i);
    if (code === 40) depth += 1; else if (code === 41) depth -= 1; else if (code === 47 && depth === 0) return i;
  }
  return -1;
}
function joined(before: string, word: string): string { return before.length === 0 ? word : before + " " + word; }

function backgroundSlotDeclarations(rawValue: string, important: boolean): Declaration[] {
  const layers = splitTopLevel(rawValue, 44);
  const images: string[] = [], positions: string[] = [], sizes: string[] = [], repeats: string[] = [], origins: string[] = [], clips: string[] = [];
  let color = "transparent";
  for (let i = 0; i < layers.length; i += 1) {
    let image = "none", position = "", size = "", repeat = "", origin = "", clip = "", past = false;
    for (const token of splitSpaceTopLevel(layers[i] ?? "")) {
      const word = lower(token);
      if (isBackgroundImageToken(token)) image = token;
      else if (isRepeatWord(word)) repeat = joined(repeat, word);
      else if (isBoxWord(word)) { if (origin.length === 0) origin = word; clip = word; }
      else if (word === "scroll" || word === "fixed" || word === "local") continue;
      else if (i === layers.length - 1 && parseColor(token) !== null) color = token;
      else {
        // What comes after the bar is the size.
        const at = barOf(token);
        const before = at < 0 ? token : token.slice(0, at), after = at < 0 ? "" : token.slice(at + 1);
        if (before.length > 0) { if (past) size = joined(size, before); else position = joined(position, before); }
        if (at >= 0) past = true;
        if (after.length > 0) size = joined(size, after);
      }
    }
    images.push(image);
    positions.push(position.length > 0 ? position : "0% 0%");
    sizes.push(size.length > 0 ? size : "auto");
    repeats.push(repeat.length > 0 ? repeat : "repeat");
    origins.push(origin.length > 0 ? origin : "padding-box");
    clips.push(clip.length > 0 ? clip : "border-box");
  }
  const out: Declaration[] = [];
  const add = (name: string, value: string): void => { out.push(createDeclaration(name, value, parseValue(name, value), important)); };
  add("background-color", color);
  add("background-image", images.join(", "));
  add("background-position", positions.join(", "));
  add("background-size", sizes.join(", "));
  add("background-repeat", repeats.join(", "));
  add("background-origin", origins.join(", "));
  add("background-clip", clips.join(", "));
  return out;
}

// Appended after the rule's own declarations (like the other shorthands): a longhand written AFTER the
// shorthand in the same rule is the later one and must win, so the shorthand does not emit it.
export function deriveBackgroundDeclarations(declarations: Declaration[]): Declaration[] {
  let shorthandIndex = -1;
  let index = 0;
  while (index < declarations.length) {
    const declaration = declarations[index];
    if (declaration !== undefined && declaration.property === "background") shorthandIndex = index;
    index += 1;
  }
  if (shorthandIndex < 0) return [];
  const shorthand = declarations[shorthandIndex];
  // A general word goes to the longhands as it is.
  if (shorthand === undefined || isGeneralWord(shorthand.rawValue)) return [];
  const slots = backgroundSlotDeclarations(trim(shorthand.rawValue), shorthand.important);
  const out: Declaration[] = [];
  let slotIndex = 0;
  while (slotIndex < slots.length) {
    const slot = slots[slotIndex];
    if (slot === undefined) return out;
    let overridden = false;
    let later = shorthandIndex + 1;
    while (later < declarations.length) {
      const candidate = declarations[later];
      if (candidate !== undefined && candidate.property === slot.property && (candidate.important || !shorthand.important)) overridden = true;
      later += 1;
    }
    if (!overridden) {
      out.push(slot);
      // The position goes after the rule's own declarations: a position of one axis written after the shorthand goes after it again.
      if (slot.property === "background-position") {
        for (let i = shorthandIndex + 1; i < declarations.length; i++) {
          const axis = declarations[i];
          if (axis !== undefined && (axis.property === "background-position-x" || axis.property === "background-position-y") && (axis.important || !shorthand.important)) out.push(axis);
        }
      }
    }
    slotIndex += 1;
  }
  return out;
}
