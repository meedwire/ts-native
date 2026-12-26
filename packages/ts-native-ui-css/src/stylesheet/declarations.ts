import { Map } from "native:map";
import type { Declaration, ParsedScalarValue, ParsedValue } from "../types";
import { isWhitespace } from "../utils/char";
import { startsWithIgnoreCase, trim } from "../utils/string";
import { len, num } from "../values/factories";
import { mathProgramText } from "../values/parse-math";
import { borderRadiusCornerFromValue, borderRadiusCornersFromValue, initialBorderImageOutset, initialBorderImageRepeat, initialBorderImageSlice, initialBorderImageSource, initialBorderImageWidth, parseBorderComponents, parseBorderImageComponents, type BorderRadiusCorner } from "../values/parse-border";
import { fontSynthesisShorthandFromLonghands, fontVariantShorthandFromLonghands, parseFontShorthand, parseFontSynthesisShorthand, parseFontVariantShorthand, parseTextDecorationShorthand, whiteSpaceShorthandFromLonghands } from "../values/parse-text";

export function stripImportant(rawValue: string): {
  value: string;
  important: boolean;
} {
  const trimmed = trim(rawValue);
  const marker = "important";
  if (
    trimmed.length >= marker.length &&
    startsWithIgnoreCase(trimmed, trimmed.length - marker.length, marker)
  ) {
    // `!important` com espacos entre o `!` e a palavra (`! important`) tambem vale (CSS Syntax 3).
    let bang = trimmed.length - marker.length - 1;
    while (bang >= 0 && isWhitespace(trimmed.charCodeAt(bang))) bang -= 1;
    if (bang >= 0 && trimmed.charCodeAt(bang) === 33) {
      return {
        value: trim(trimmed.slice(0, bang)),
        important: true,
      };
    }
  }
  return { value: trimmed, important: false };
}

export interface FlexComponents {
  grow: ParsedScalarValue;
  shrink: ParsedScalarValue;
  basis: ParsedScalarValue;
}

export interface FlexFlowComponents {
  direction: ParsedScalarValue | undefined;
  wrap: ParsedScalarValue | undefined;
}

export function createDeclaration(
  property: string,
  rawValue: string,
  value: ParsedValue,
  important: boolean,
): Declaration {
  return { property, rawValue, value, important };
}

export function scalarFromValue(
  value: ParsedValue,
): ParsedScalarValue | undefined {
  if (value.kind === "list") return undefined;
  return value;
}

export function scalarRawValue(value: ParsedScalarValue): string {
  if (value.kind === "length") return value.unit === "calc" ? mathProgramText(value.value) : "" + value.value + value.unit;
  if (value.kind === "number") return "" + value.value;
  if (value.kind === "color") return value.text;
  if (value.kind === "string") return value.value;
  return value.value;
}

export function valueRawValue(value: ParsedValue): string {
  if (value.kind !== "list") return scalarRawValue(value);
  let out = "";
  let i = 0;
  while (i < value.items.length) {
    if (i > 0) out += " ";
    out += scalarRawValue(value.items[i]!);
    i += 1;
  }
  return out;
}

function declarationKeyword(value: string): ParsedScalarValue {
  return { kind: "keyword", value };
}

export function boxItemsFromValue(
  value: ParsedValue,
): ParsedScalarValue[] | undefined {
  const items = value.kind === "list" ? value.items : [value];
  if (items.length === 0) return undefined;
  const first = items[0]!;
  if (items.length === 1) return [first, first, first, first];
  const second = items[1]!;
  if (items.length === 2) return [first, second, first, second];
  const third = items[2]!;
  if (items.length === 3) return [first, second, third, second];
  return [first, second, third, items[3]!];
}

export function gapItemsFromValue(
  value: ParsedValue,
): ParsedScalarValue[] | undefined {
  const items = value.kind === "list" ? value.items : [value];
  if (items.length === 0) return undefined;
  const row = items[0]!;
  const column = items.length > 1 ? items[1]! : row;
  return [row, column];
}

export function flexComponentDefault(
  grow: number,
  shrink: number,
  basis: ParsedScalarValue,
): FlexComponents {
  return {
    grow: num(grow),
    shrink: num(shrink),
    basis,
  };
}

export function flexComponents(
  value: ParsedValue,
): FlexComponents | undefined {
  if (value.kind === "keyword") {
    if (value.value === "none")
      return flexComponentDefault(0, 0, {
        kind: "keyword",
        value: "auto",
      });
    if (value.value === "auto")
      return flexComponentDefault(1, 1, {
        kind: "keyword",
        value: "auto",
      });
    if (value.value === "initial" || value.value === "unset" || value.value === "revert")
      return flexComponentDefault(0, 1, {
        kind: "keyword",
        value: "auto",
      });
    return undefined;
  }
  if (value.kind !== "list" || value.items.length === 0) return undefined;
  const first = value.items[0]!;
  let grow: ParsedScalarValue = num(1);
  let shrink: ParsedScalarValue = num(1);
  let basis: ParsedScalarValue = len(0, "%");
  if (first.kind === "number") grow = first;
  else basis = first;
  if (value.items.length > 1) {
    const second = value.items[1]!;
    if (second.kind === "number") shrink = second;
    else basis = second;
  }
  if (value.items.length > 2) basis = value.items[2]!;
  return { grow, shrink, basis };
}

function isFlexDirectionValue(value: ParsedScalarValue): boolean {
  if (value.kind !== "keyword") return false;
  return (
    value.value === "row" ||
    value.value === "row-reverse" ||
    value.value === "column" ||
    value.value === "column-reverse"
  );
}

function isFlexWrapValue(value: ParsedScalarValue): boolean {
  if (value.kind !== "keyword") return false;
  return (
    value.value === "nowrap" ||
    value.value === "wrap" ||
    value.value === "wrap-reverse"
  );
}

export function flexFlowComponents(
  value: ParsedValue,
): FlexFlowComponents | undefined {
  const items = value.kind === "list" ? value.items : [value];
  if (items.length === 0) return undefined;
  let direction: ParsedScalarValue | undefined = undefined;
  let wrap: ParsedScalarValue | undefined = undefined;
  let index = 0;
  while (index < items.length) {
    const item = items[index]!;
    if (direction === undefined && isFlexDirectionValue(item)) direction = item;
    else if (wrap === undefined && isFlexWrapValue(item)) wrap = item;
    index += 1;
  }
  if (direction === undefined && wrap === undefined) return undefined;
  return { direction: direction, wrap: wrap };
}

export function scalarValuesEqual(
  left: ParsedScalarValue,
  right: ParsedScalarValue,
): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "length" && right.kind === "length")
    return left.value === right.value && left.unit === right.unit;
  if (left.kind === "number" && right.kind === "number")
    return left.value === right.value;
  if (left.kind === "color" && right.kind === "color")
    return (
      left.r === right.r &&
      left.g === right.g &&
      left.b === right.b &&
      left.a === right.a &&
      left.text === right.text
    );
  return scalarRawValue(left) === scalarRawValue(right);
}

// The shorthands and the longhands each one is made of, in the order they come out. A longhand is known by a number: that of its
// shorthand times eight, and its place in it.
const families = (
  "margin margin-top margin-right margin-bottom margin-left;" +
  "padding padding-top padding-right padding-bottom padding-left;" +
  "scroll-padding scroll-padding-top scroll-padding-right scroll-padding-bottom scroll-padding-left;" +
  "scroll-margin scroll-margin-top scroll-margin-right scroll-margin-bottom scroll-margin-left;" +
  "border-width border-top-width border-right-width border-bottom-width border-left-width;" +
  "border-color border-top-color border-right-color border-bottom-color border-left-color;" +
  "border-style border-top-style border-right-style border-bottom-style border-left-style;" +
  "border-radius border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius;" +
  "border-image border-image-source border-image-slice border-image-width border-image-outset border-image-repeat;" +
  "gap row-gap column-gap;" +
  "overflow overflow-x overflow-y;" +
  "overscroll-behavior overscroll-behavior-x overscroll-behavior-y;" +
  "flex flex-grow flex-shrink flex-basis;" +
  "flex-flow flex-direction flex-wrap;" +
  "font font-family font-size font-style font-weight font-stretch font-width line-height;" +
  "font-variant font-variant-ligatures font-variant-caps font-variant-numeric font-variant-east-asian font-variant-position font-variant-alternates;" +
  "font-synthesis font-synthesis-weight font-synthesis-style font-synthesis-small-caps font-synthesis-position;" +
  "text-decoration text-decoration-line text-decoration-style text-decoration-color text-decoration-thickness;" +
  "white-space white-space-collapse text-wrap-mode text-wrap-style;" +
  "word-wrap overflow-wrap"
).split(";").map((names) => names.split(" "));
const MARGIN = 0, SCROLL_PADDING = 2, SCROLL_MARGIN = 3, BORDER_WIDTH = 4, BORDER_COLOR = 5, BORDER_STYLE = 6, BORDER_RADIUS = 7, BORDER_IMAGE = 8, GAP = 9;
const OVERFLOW = 10, OVERSCROLL = 11, FLEX = 12, FLEX_FLOW = 13, FONT = 14, VARIANT = 15, SYNTHESIS = 16, DECORATION = 17, WHITE_SPACE = 18, WRAP = 19;
// Of each shorthand, what stands for a longhand that is not there: 0 = 0px.
const missingWords = "0 0 auto 0 0 - none 0 - normal visible auto - - - normal auto".split(" ");
// Bits by number of shorthand: the longhands that take a list, those that come out of a shorthand, all as important as the most
// important of them or each by itself, and the shorthands that come out of longhands.
const TAKES_LISTS = (1 << BORDER_IMAGE) | (1 << FONT) | (1 << VARIANT) | (1 << DECORATION) | (1 << WRAP);
const SPLIT_ALIKE = (1 << SCROLL_PADDING) | (1 << SCROLL_MARGIN) | (1 << OVERFLOW) | (1 << OVERSCROLL) | (1 << FLEX) | (1 << FLEX_FLOW);
const SPLIT = SPLIT_ALIKE | (1 << BORDER_IMAGE) | (1 << FONT) | (1 << VARIANT) | (1 << SYNTHESIS) | (1 << DECORATION);
const NOT_JOINED = (1 << BORDER_IMAGE) | (1 << FLEX) | (1 << FONT) | (1 << DECORATION);
const partNumbers = new Map<string, number>(), familyNumbers = new Map<string, number>();
for (let family = 0; family < families.length; family++) {
  const names = families[family]!;
  if (family < WHITE_SPACE) familyNumbers.set(names[0]!, family);
  if (family !== FLEX_FLOW) for (let i = 1; i < names.length; i++) partNumbers.set(names[i]!, family * 8 + i - 1);
}
partNumbers.set("word-wrap", WRAP * 8);

// The longhands of the block being read, by number, whether it says them by themselves or through a shorthand.
// Bits by number of shorthand: one that was written, and one with a longhand that was.
const said = new Map<number, Declaration>();
let whole = 0, parts = 0;

function readLonghand(d: Declaration): void {
  const at = partNumbers.get(d.property), family = at === undefined ? familyNumbers.get(d.property) : at >> 3;
  if (at === undefined || family === undefined) {
    if (family !== undefined) readWhole(family, d);
    else if (d.property.startsWith("border")) readBorder(d);
    return;
  }
  if (family === BORDER_RADIUS) {
    const corner = borderRadiusCornerFromValue(d.value);
    if (corner === undefined) return;
    say(at, corner.horizontal, d.important);
    say(at + 4, corner.vertical, d.important);
  } else {
    if (d.value.kind === "list" && ((TAKES_LISTS >> family) & 1) === 0) return;
    say(at, d.value, d.important);
    // Two names of one thing: `font-stretch` and `font-width`.
    if (at === FONT * 8 + 4 || at === FONT * 8 + 5) say(at ^ 1, d.value, d.important);
  }
  parts |= 1 << family;
}

function writeDerived(out: Declaration[]): void {
  if ((parts & (15 << BORDER_WIDTH)) !== 0) parts |= 15 << BORDER_WIDTH;
  if ((whole & (1 << MARGIN)) === 0) parts &= ~(1 << MARGIN);
  const split = whole & SPLIT, join = parts & ~NOT_JOINED;
  if ((split | join) === 0) return;
  for (let family = 0; family < families.length; family++) {
    if (((split >> family) & 1) !== 0) splitFamily(out, family);
    if (((join >> family) & 1) !== 0) joinFamily(out, family);
  }
}

function say(at: number, value: ParsedValue | undefined, important: boolean): void {
  if (value !== undefined && (important || said.get(at)?.important !== true)) said.set(at, createDeclaration("", "", value, important));
}
function sayAll(family: number, values: (ParsedValue | undefined)[], important: boolean): void {
  for (let i = 0; i < values.length; i++) say(family * 8 + i, values[i], important);
}

function readWhole(family: number, d: Declaration): void {
  const important = d.important, normal = declarationKeyword("normal");
  if (family < BORDER_RADIUS) sayAll(family, boxItemsFromValue(d.value) ?? [], important);
  else if (family === BORDER_RADIUS) {
    const corners = borderRadiusCornersFromValue(d.value) ?? [];
    sayAll(family, [...corners.map((corner) => corner.horizontal), ...corners.map((corner) => corner.vertical)], important);
  } else if (family === BORDER_IMAGE) {
    const image = parseBorderImageComponents(d.rawValue);
    sayAll(family, [
      image.source ?? initialBorderImageSource(), image.slice ?? initialBorderImageSlice(), image.width ?? initialBorderImageWidth(),
      image.outset ?? initialBorderImageOutset(), image.repeat ?? initialBorderImageRepeat(),
    ], important);
  } else if (family < FLEX) sayAll(family, gapItemsFromValue(d.value) ?? [], important);
  else if (family === FLEX) {
    const flex = flexComponents(d.value);
    if (flex === undefined) return;
    sayAll(family, [flex.grow, flex.shrink, flex.basis], important);
  } else if (family === FLEX_FLOW) {
    const flow = flexFlowComponents(d.value);
    if (flow === undefined) return;
    sayAll(family, [flow.direction, flow.wrap], important);
  } else if (family === FONT) {
    const font = parseFontShorthand(d.rawValue);
    if (font === undefined) return;
    const stretch = font.stretch ?? normal;
    sayAll(family, [font.family, font.size, font.style ?? normal, font.weight ?? normal, stretch, stretch, font.lineHeight ?? normal], important);
    sayAll(VARIANT, [normal, font.variant ?? normal, normal, normal, normal, normal], important);
    whole |= 1 << VARIANT;
  } else if (family === VARIANT) {
    const variant = parseFontVariantShorthand(d.rawValue);
    if (variant === undefined) return;
    sayAll(family, [
      variant.ligatures ?? normal, variant.caps ?? normal, variant.numeric ?? normal, variant.eastAsian ?? normal, variant.position ?? normal,
      variant.alternates ?? normal,
    ], important);
  } else if (family === SYNTHESIS) {
    const synthesis = parseFontSynthesisShorthand(d.rawValue);
    if (synthesis === undefined) return;
    sayAll(family, [synthesis.weight, synthesis.style, synthesis.smallCaps, synthesis.position], important);
  } else {
    const decoration = parseTextDecorationShorthand(d.rawValue);
    if (decoration === undefined) return;
    sayAll(family, [decoration.line, decoration.style, decoration.color, decoration.thickness], important);
  }
  whole |= 1 << family;
}
// `border` and `border-top` to `border-left`.
function readBorder(d: Declaration): void {
  const side = borderNames.indexOf(d.property);
  if (side < 0) return;
  const { width, color, style } = parseBorderComponents(d.rawValue), all = [width, color, style];
  for (let i = 0; i < all.length; i++) {
    const part = all[i];
    if (side === 4) sayAll(BORDER_WIDTH + i, [part, part, part, part], d.important); else say((BORDER_WIDTH + i) * 8 + side, part, d.important);
    if (part !== undefined || side === 4) parts |= 1 << BORDER_WIDTH;
  }
}

function isImportant(family: number): boolean {
  for (let i = 0; i < 8; i++) if (said.get(family * 8 + i)?.important === true) return true;
  return false;
}
function splitFamily(out: Declaration[], family: number): void {
  const names = families[family]!, alike = ((SPLIT_ALIKE >> family) & 1) !== 0 && isImportant(family);
  for (let i = 1; i < names.length; i++) {
    const one = said.get(family * 8 + i - 1);
    if (one !== undefined) out.push(createDeclaration(names[i]!, valueRawValue(one.value), one.value, alike || one.important));
  }
}
function joinFamily(out: Declaration[], family: number): void {
  const names = families[family]!, important = isImportant(family), word = missingWords[family] ?? "", items: ParsedScalarValue[] = [];
  let missing = word === "0" ? len(0, "px") : declarationKeyword(word), first = missing, count = 0;
  for (let i = 0; i < (family === BORDER_RADIUS ? 8 : names.length - 1); i++) {
    const value = said.get(family * 8 + i)?.value;
    if (family === WHITE_SPACE) missing = declarationKeyword(i === 0 ? "collapse" : i === 1 ? "wrap" : "auto");
    items.push((value === undefined ? undefined : scalarFromValue(value)) ?? missing);
    if (value !== undefined && count++ === 0) first = items[i]!;
    // The second axis is as the first.
    if (family >= GAP && family <= OVERSCROLL) missing = items[0]!;
  }
  if (count === 0) return;
  let value: ParsedValue = { kind: "list", items };
  if (family === BORDER_COLOR) {
    // One color when it is all there is to say, and four only when all of them are said.
    if (count < 4 || items.every((item) => scalarValuesEqual(first, item))) value = first;
  } else if (family === BORDER_RADIUS) {
    const across = items.slice(0, 4), down = items.slice(4);
    value = { kind: "list", items: across.every((item, i) => scalarValuesEqual(item, down[i]!)) ? across : [...across, declarationKeyword("/"), ...down] };
  } else if (family === VARIANT) {
    const part = (i: number): ParsedValue => said.get(VARIANT * 8 + i)?.value ?? missing;
    value = fontVariantShorthandFromLonghands(part(0), part(1), part(2), part(3), part(4), part(5));
  } else if (family === SYNTHESIS) value = fontSynthesisShorthandFromLonghands(items[0]!, items[1]!, items[2]!, items[3]!);
  else if (family === WHITE_SPACE) value = whiteSpaceShorthandFromLonghands(items[0]!, items[1]!, items[2]!);
  else if (family === WRAP) { splitFamily(out, WRAP); value = said.get(WRAP * 8)!.value; }
  out.push(createDeclaration(names[0]!, valueRawValue(value), value, important));
}
const borderNames = "border-top border-right border-bottom border-left border".split(" ");

// What the shorthands of a block say of their longhands, and its longhands of their shorthands.
export function deriveCascadeDeclarations(declarations: Declaration[]): Declaration[] {
  const derived: Declaration[] = [];
  whole = parts = 0;
  for (const declaration of declarations) readLonghand(declaration);
  writeDerived(derived);
  said.clear();
  return derived;
}
