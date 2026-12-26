import type { Declaration } from "../types";
import { createDeclaration } from "../stylesheet/declarations";
import { splitSpaceTopLevel } from "../utils/split";
import { lower, trim } from "../utils/string";
import { parseColor } from "./parse-color";
import { parseValue } from "./parse-value";

// `outline` shorthand (CSS UI 4): `<outline-width> || <outline-style> || <outline-color>`, any order, each at most
// once. It sets the three longhands; the ones left out go back to their initial value (`medium`, `none`,
// `currentcolor`). A token that is none of the three makes the whole declaration invalid (dropped, as a browser
// does). `outline-style` accepts `auto` besides the `<line-style>` keywords of border (but not `hidden`).

function isOutlineStyleKeyword(token: string): boolean {
  const word = lower(token);
  return (
    word === "none" || word === "auto" || word === "dotted" || word === "dashed" || word === "solid" ||
    word === "double" || word === "groove" || word === "ridge" || word === "inset" || word === "outset"
  );
}

function isOutlineWidthToken(token: string): boolean {
  const word = lower(token);
  if (word === "thin" || word === "medium" || word === "thick") return true;
  const first = token.charCodeAt(0);
  return (first >= 48 && first <= 57) || first === 46 || first === 43 || first === 45;
}

function outlineSlotDeclarations(rawValue: string, important: boolean): Declaration[] {
  const tokens = splitSpaceTopLevel(rawValue);
  let width = "";
  let style = "";
  let color = "";
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index] ?? "";
    if (isOutlineStyleKeyword(token) && style.length === 0) style = token;
    else if (isOutlineWidthToken(token) && width.length === 0) width = token;
    else if (color.length === 0 && (lower(token) === "currentcolor" || parseColor(token) !== null)) color = token;
    else return [];
    index += 1;
  }
  if (tokens.length === 0) return [];
  const out: Declaration[] = [];
  const widthText = width.length > 0 ? width : "medium";
  const styleText = style.length > 0 ? style : "none";
  const colorText = color.length > 0 ? color : "currentcolor";
  out.push(createDeclaration("outline-width", widthText, parseValue("outline-width", widthText), important));
  out.push(createDeclaration("outline-style", styleText, parseValue("outline-style", styleText), important));
  out.push(createDeclaration("outline-color", colorText, parseValue("outline-color", colorText), important));
  return out;
}

// Appended after the rule's own declarations (like the other shorthands): a longhand written AFTER the
// shorthand in the same rule is the later one and must win, so the shorthand does not emit it.
export function deriveOutlineDeclarations(declarations: Declaration[]): Declaration[] {
  let shorthandIndex = -1;
  let index = 0;
  while (index < declarations.length) {
    const declaration = declarations[index];
    if (declaration !== undefined && declaration.property === "outline") shorthandIndex = index;
    index += 1;
  }
  if (shorthandIndex < 0) return [];
  const shorthand = declarations[shorthandIndex];
  if (shorthand === undefined) return [];
  const slots = outlineSlotDeclarations(trim(shorthand.rawValue), shorthand.important);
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
    if (!overridden) out.push(slot);
    slotIndex += 1;
  }
  return out;
}
