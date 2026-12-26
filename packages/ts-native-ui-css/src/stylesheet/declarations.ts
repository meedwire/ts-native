import type { Declaration, ParsedScalarValue, ParsedValue } from "../types";
import { isWhitespace } from "../utils/char";
import { startsWithIgnoreCase, trim } from "../utils/string";
import { len, num } from "../values/factories";
import { mathProgramText } from "../values/parse-math";
import { borderRadiusCornerFromValue, borderRadiusCornersFromValue, initialBorderImageOutset, initialBorderImageRepeat, initialBorderImageSlice, initialBorderImageSource, initialBorderImageWidth, parseBorderComponents, parseBorderImageComponents, type BorderRadiusCorner } from "../values/parse-border";
import { fontSynthesisShorthandFromLonghands, fontVariantShorthandFromLonghands, parseFontShorthand, parseFontSynthesisShorthand, parseFontVariantShorthand, parseTextDecorationShorthand, whiteSpaceShorthandFromLonghands } from "../values/parse-text";
import { isBorderColorSideProperty, isBorderRadiusCornerProperty, isBorderSideShorthandProperty, isBorderStyleSideProperty, isBorderWidthSideProperty, isMarginSideProperty, isPaddingSideProperty, isScrollMarginSideProperty, isScrollPaddingSideProperty } from "../values/properties";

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

export function shouldReplaceSlot(
  current: ParsedValue | undefined,
  currentImportant: boolean,
  incomingImportant: boolean,
): boolean {
  if (current === undefined) return true;
  if (incomingImportant && !currentImportant) return true;
  if (!incomingImportant && currentImportant) return false;
  return true;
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

interface DeclarationSlot {
  value: ParsedValue | undefined;
  important: boolean;
}

function setDeclarationSlot(
  slot: DeclarationSlot,
  value: ParsedValue,
  important: boolean,
): void {
  if (shouldReplaceSlot(slot.value, slot.important, important)) {
    slot.value = value;
    slot.important = important;
  }
}

function setScalarDeclarationSlot(
  slot: DeclarationSlot,
  value: ParsedScalarValue,
  important: boolean,
): void {
  setDeclarationSlot(slot, value, important);
}

function pushDerivedSlot(
  out: Declaration[],
  property: string,
  slot: DeclarationSlot,
): void {
  if (slot.value === undefined) return;
  out.push(
    createDeclaration(
      property,
      valueRawValue(slot.value),
      slot.value,
      slot.important,
    ),
  );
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

export function axisItemsFromValue(
  value: ParsedValue,
): ParsedScalarValue[] | undefined {
  const items = value.kind === "list" ? value.items : [value];
  if (items.length === 0) return undefined;
  const x = items[0]!;
  const y = items.length > 1 ? items[1]! : x;
  return [x, y];
}

export function marginSideIndex(property: string): number {
  if (property === "margin-top") return 0;
  if (property === "margin-right") return 1;
  if (property === "margin-bottom") return 2;
  if (property === "margin-left") return 3;
  return -1;
}

export function paddingSideIndex(property: string): number {
  if (property === "padding-top") return 0;
  if (property === "padding-right") return 1;
  if (property === "padding-bottom") return 2;
  if (property === "padding-left") return 3;
  return -1;
}

export function scrollPaddingSideIndex(property: string): number {
  if (property === "scroll-padding-top") return 0;
  if (property === "scroll-padding-right") return 1;
  if (property === "scroll-padding-bottom") return 2;
  if (property === "scroll-padding-left") return 3;
  return -1;
}

export function scrollMarginSideIndex(property: string): number {
  if (property === "scroll-margin-top") return 0;
  if (property === "scroll-margin-right") return 1;
  if (property === "scroll-margin-bottom") return 2;
  if (property === "scroll-margin-left") return 3;
  return -1;
}

export function borderSideIndex(property: string): number {
  if (property === "border-top") return 0;
  if (property === "border-right") return 1;
  if (property === "border-bottom") return 2;
  if (property === "border-left") return 3;
  return -1;
}

export function borderWidthSideIndex(property: string): number {
  if (property === "border-top-width") return 0;
  if (property === "border-right-width") return 1;
  if (property === "border-bottom-width") return 2;
  if (property === "border-left-width") return 3;
  return -1;
}

export function borderColorSideIndex(property: string): number {
  if (property === "border-top-color") return 0;
  if (property === "border-right-color") return 1;
  if (property === "border-bottom-color") return 2;
  if (property === "border-left-color") return 3;
  return -1;
}

export function borderStyleSideIndex(property: string): number {
  if (property === "border-top-style") return 0;
  if (property === "border-right-style") return 1;
  if (property === "border-bottom-style") return 2;
  if (property === "border-left-style") return 3;
  return -1;
}

export function borderRadiusCornerIndex(property: string): number {
  if (property === "border-top-left-radius") return 0;
  if (property === "border-top-right-radius") return 1;
  if (property === "border-bottom-right-radius") return 2;
  if (property === "border-bottom-left-radius") return 3;
  return -1;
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

export function boxValuesToDeclaration(
  property: string,
  values: (ParsedScalarValue | undefined)[],
  important: boolean,
  fallback: ParsedScalarValue,
): Declaration | undefined {
  const topValue = values[0];
  const rightValue = values[1];
  const bottomValue = values[2];
  const leftValue = values[3];
  if (
    topValue === undefined &&
    rightValue === undefined &&
    bottomValue === undefined &&
    leftValue === undefined
  ) {
    return undefined;
  }
  const top = topValue === undefined ? fallback : topValue;
  const right = rightValue === undefined ? fallback : rightValue;
  const bottom = bottomValue === undefined ? fallback : bottomValue;
  const left = leftValue === undefined ? fallback : leftValue;
  const rawValue =
    scalarRawValue(top) +
    " " +
    scalarRawValue(right) +
    " " +
    scalarRawValue(bottom) +
    " " +
    scalarRawValue(left);
  return createDeclaration(
    property,
    rawValue,
    { kind: "list", items: [top, right, bottom, left] },
    important,
  );
}

export function boxScalarToDeclaration(
  property: string,
  values: (ParsedScalarValue | undefined)[],
  important: boolean,
): Declaration | undefined {
  let value = values[0];
  if (value === undefined) value = values[1];
  if (value === undefined) value = values[2];
  if (value === undefined) value = values[3];
  if (value === undefined) return undefined;
  // Os quatro lados definidos e diferentes (`border: 4px solid #333; border-top-color: #fff`): a lista de 4 valores, na ordem
  // top right bottom left. Antes o primeiro lado valia para todos e o `border-top-color` pintava a borda inteira.
  const top = values[0];
  const right = values[1];
  const bottom = values[2];
  const left = values[3];
  if (top !== undefined && right !== undefined && bottom !== undefined && left !== undefined) {
    if (!(scalarValuesEqual(top, right) && scalarValuesEqual(top, bottom) && scalarValuesEqual(top, left))) {
      return createDeclaration(
        property,
        scalarRawValue(top) + " " + scalarRawValue(right) + " " + scalarRawValue(bottom) + " " + scalarRawValue(left),
        { kind: "list", items: [top, right, bottom, left] },
        important,
      );
    }
  }
  return createDeclaration(
    property,
    scalarRawValue(value),
    value,
    important,
  );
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

export function borderRadiusValuesToDeclaration(
  property: string,
  values: (BorderRadiusCorner | undefined)[],
  important: boolean,
  fallback: ParsedScalarValue,
): Declaration | undefined {
  let hasValue = false;
  let i = 0;
  while (i < values.length) {
    if (values[i] !== undefined) hasValue = true;
    i += 1;
  }
  if (!hasValue) return undefined;
  const first = values[0] === undefined ? { horizontal: fallback, vertical: fallback } : values[0]!;
  const second = values[1] === undefined ? { horizontal: fallback, vertical: fallback } : values[1]!;
  const third = values[2] === undefined ? { horizontal: fallback, vertical: fallback } : values[2]!;
  const fourth = values[3] === undefined ? { horizontal: fallback, vertical: fallback } : values[3]!;
  const horizontal = [
    first.horizontal,
    second.horizontal,
    third.horizontal,
    fourth.horizontal,
  ];
  const vertical = [
    first.vertical,
    second.vertical,
    third.vertical,
    fourth.vertical,
  ];
  let elliptical = false;
  i = 0;
  while (i < horizontal.length) {
    if (!scalarValuesEqual(horizontal[i]!, vertical[i]!)) elliptical = true;
    i += 1;
  }
  if (!elliptical) {
    return boxValuesToDeclaration(property, horizontal, important, fallback);
  }
  const slash: ParsedScalarValue = { kind: "keyword", value: "/" };
  const items = [
    horizontal[0]!,
    horizontal[1]!,
    horizontal[2]!,
    horizontal[3]!,
    slash,
    vertical[0]!,
    vertical[1]!,
    vertical[2]!,
    vertical[3]!,
  ];
  const rawValue =
    scalarRawValue(horizontal[0]!) +
    " " +
    scalarRawValue(horizontal[1]!) +
    " " +
    scalarRawValue(horizontal[2]!) +
    " " +
    scalarRawValue(horizontal[3]!) +
    " / " +
    scalarRawValue(vertical[0]!) +
    " " +
    scalarRawValue(vertical[1]!) +
    " " +
    scalarRawValue(vertical[2]!) +
    " " +
    scalarRawValue(vertical[3]!);
  return createDeclaration(
    property,
    rawValue,
    { kind: "list", items },
    important,
  );
}

function deriveTextCascadeDeclarations(
  declarations: Declaration[],
): Declaration[] {
  const derived: Declaration[] = [];
  const normal: ParsedScalarValue = declarationKeyword("normal");
  const auto: ParsedScalarValue = declarationKeyword("auto");
  const none: ParsedScalarValue = declarationKeyword("none");
  const fontFamily: DeclarationSlot = { value: undefined, important: false };
  const fontSize: DeclarationSlot = { value: undefined, important: false };
  const fontStyle: DeclarationSlot = { value: undefined, important: false };
  const fontWeight: DeclarationSlot = { value: undefined, important: false };
  const fontStretch: DeclarationSlot = { value: undefined, important: false };
  const fontWidth: DeclarationSlot = { value: undefined, important: false };
  const lineHeight: DeclarationSlot = { value: undefined, important: false };
  const fontVariantLigatures: DeclarationSlot = { value: undefined, important: false };
  const fontVariantCaps: DeclarationSlot = { value: undefined, important: false };
  const fontVariantNumeric: DeclarationSlot = { value: undefined, important: false };
  const fontVariantEastAsian: DeclarationSlot = { value: undefined, important: false };
  const fontVariantPosition: DeclarationSlot = { value: undefined, important: false };
  const fontVariantAlternates: DeclarationSlot = { value: undefined, important: false };
  const fontSynthesisWeight: DeclarationSlot = { value: undefined, important: false };
  const fontSynthesisStyle: DeclarationSlot = { value: undefined, important: false };
  const fontSynthesisSmallCaps: DeclarationSlot = { value: undefined, important: false };
  const fontSynthesisPosition: DeclarationSlot = { value: undefined, important: false };
  const textDecorationLine: DeclarationSlot = { value: undefined, important: false };
  const textDecorationStyle: DeclarationSlot = { value: undefined, important: false };
  const textDecorationColor: DeclarationSlot = { value: undefined, important: false };
  const textDecorationThickness: DeclarationSlot = { value: undefined, important: false };
  const whiteSpaceCollapse: DeclarationSlot = { value: undefined, important: false };
  const textWrapMode: DeclarationSlot = { value: undefined, important: false };
  const textWrapStyle: DeclarationSlot = { value: undefined, important: false };
  const overflowWrap: DeclarationSlot = { value: undefined, important: false };
  let fontShorthandUsed = false;
  let fontVariantShorthandUsed = false;
  let fontVariantLonghandUsed = false;
  let fontSynthesisShorthandUsed = false;
  let fontSynthesisLonghandUsed = false;
  let textDecorationShorthandUsed = false;
  let textDecorationLonghandUsed = false;
  let whiteSpaceShorthandUsed = false;
  let whiteSpaceLonghandUsed = false;
  let overflowWrapAliasUsed = false;
  let order = 0;
  while (order < declarations.length) {
    const declaration = declarations[order]!;
    const property = declaration.property;
    if (property === "font") {
      const font = parseFontShorthand(declaration.rawValue);
      if (font !== undefined) {
        fontShorthandUsed = true;
        setDeclarationSlot(fontFamily, font.family, declaration.important);
        setDeclarationSlot(fontSize, font.size, declaration.important);
        setDeclarationSlot(
          fontStyle,
          font.style === undefined ? normal : font.style,
          declaration.important,
        );
        setDeclarationSlot(
          fontWeight,
          font.weight === undefined ? normal : font.weight,
          declaration.important,
        );
        setDeclarationSlot(
          fontStretch,
          font.stretch === undefined ? normal : font.stretch,
          declaration.important,
        );
        setDeclarationSlot(
          fontWidth,
          font.stretch === undefined ? normal : font.stretch,
          declaration.important,
        );
        setDeclarationSlot(
          lineHeight,
          font.lineHeight === undefined ? normal : font.lineHeight,
          declaration.important,
        );
        setDeclarationSlot(
          fontVariantCaps,
          font.variant === undefined ? normal : font.variant,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantLigatures,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantNumeric,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantEastAsian,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantPosition,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantAlternates,
          normal,
          declaration.important,
        );
        fontVariantShorthandUsed = true;
      }
    } else if (property === "font-family") {
      setDeclarationSlot(fontFamily, declaration.value, declaration.important);
    } else if (property === "font-size") {
      setDeclarationSlot(fontSize, declaration.value, declaration.important);
    } else if (property === "font-style") {
      setDeclarationSlot(fontStyle, declaration.value, declaration.important);
    } else if (property === "font-weight") {
      setDeclarationSlot(fontWeight, declaration.value, declaration.important);
    } else if (property === "font-stretch") {
      setDeclarationSlot(fontStretch, declaration.value, declaration.important);
      setDeclarationSlot(fontWidth, declaration.value, declaration.important);
    } else if (property === "font-width") {
      setDeclarationSlot(fontStretch, declaration.value, declaration.important);
      setDeclarationSlot(fontWidth, declaration.value, declaration.important);
    } else if (property === "line-height") {
      setDeclarationSlot(lineHeight, declaration.value, declaration.important);
    } else if (property === "font-variant") {
      const variant = parseFontVariantShorthand(declaration.rawValue);
      if (variant !== undefined) {
        fontVariantShorthandUsed = true;
        setScalarDeclarationSlot(
          fontVariantLigatures,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantCaps,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantNumeric,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantEastAsian,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantPosition,
          normal,
          declaration.important,
        );
        setScalarDeclarationSlot(
          fontVariantAlternates,
          normal,
          declaration.important,
        );
        if (variant.ligatures !== undefined)
          setDeclarationSlot(fontVariantLigatures, variant.ligatures, declaration.important);
        if (variant.caps !== undefined)
          setDeclarationSlot(fontVariantCaps, variant.caps, declaration.important);
        if (variant.numeric !== undefined)
          setDeclarationSlot(fontVariantNumeric, variant.numeric, declaration.important);
        if (variant.eastAsian !== undefined)
          setDeclarationSlot(fontVariantEastAsian, variant.eastAsian, declaration.important);
        if (variant.position !== undefined)
          setDeclarationSlot(fontVariantPosition, variant.position, declaration.important);
        if (variant.alternates !== undefined)
          setDeclarationSlot(fontVariantAlternates, variant.alternates, declaration.important);
      }
    } else if (property === "font-variant-ligatures") {
      fontVariantLonghandUsed = true;
      setDeclarationSlot(fontVariantLigatures, declaration.value, declaration.important);
    } else if (property === "font-variant-caps") {
      fontVariantLonghandUsed = true;
      setDeclarationSlot(fontVariantCaps, declaration.value, declaration.important);
    } else if (property === "font-variant-numeric") {
      fontVariantLonghandUsed = true;
      setDeclarationSlot(fontVariantNumeric, declaration.value, declaration.important);
    } else if (property === "font-variant-east-asian") {
      fontVariantLonghandUsed = true;
      setDeclarationSlot(fontVariantEastAsian, declaration.value, declaration.important);
    } else if (property === "font-variant-position") {
      fontVariantLonghandUsed = true;
      setDeclarationSlot(fontVariantPosition, declaration.value, declaration.important);
    } else if (property === "font-variant-alternates") {
      fontVariantLonghandUsed = true;
      setDeclarationSlot(fontVariantAlternates, declaration.value, declaration.important);
    } else if (property === "font-synthesis") {
      const synthesis = parseFontSynthesisShorthand(declaration.rawValue);
      if (synthesis !== undefined) {
        fontSynthesisShorthandUsed = true;
        setScalarDeclarationSlot(fontSynthesisWeight, synthesis.weight, declaration.important);
        setScalarDeclarationSlot(fontSynthesisStyle, synthesis.style, declaration.important);
        setScalarDeclarationSlot(fontSynthesisSmallCaps, synthesis.smallCaps, declaration.important);
        setScalarDeclarationSlot(fontSynthesisPosition, synthesis.position, declaration.important);
      }
    } else if (property === "font-synthesis-weight") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        fontSynthesisLonghandUsed = true;
        setScalarDeclarationSlot(fontSynthesisWeight, scalar, declaration.important);
      }
    } else if (property === "font-synthesis-style") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        fontSynthesisLonghandUsed = true;
        setScalarDeclarationSlot(fontSynthesisStyle, scalar, declaration.important);
      }
    } else if (property === "font-synthesis-small-caps") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        fontSynthesisLonghandUsed = true;
        setScalarDeclarationSlot(fontSynthesisSmallCaps, scalar, declaration.important);
      }
    } else if (property === "font-synthesis-position") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        fontSynthesisLonghandUsed = true;
        setScalarDeclarationSlot(fontSynthesisPosition, scalar, declaration.important);
      }
    } else if (property === "text-decoration") {
      const decoration = parseTextDecorationShorthand(declaration.rawValue);
      if (decoration !== undefined) {
        textDecorationShorthandUsed = true;
        setDeclarationSlot(textDecorationLine, decoration.line, declaration.important);
        setScalarDeclarationSlot(textDecorationStyle, decoration.style, declaration.important);
        setScalarDeclarationSlot(textDecorationColor, decoration.color, declaration.important);
        setScalarDeclarationSlot(textDecorationThickness, decoration.thickness, declaration.important);
      }
    } else if (property === "text-decoration-line") {
      textDecorationLonghandUsed = true;
      setDeclarationSlot(textDecorationLine, declaration.value, declaration.important);
    } else if (property === "text-decoration-style") {
      textDecorationLonghandUsed = true;
      setDeclarationSlot(textDecorationStyle, declaration.value, declaration.important);
    } else if (property === "text-decoration-color") {
      textDecorationLonghandUsed = true;
      setDeclarationSlot(textDecorationColor, declaration.value, declaration.important);
    } else if (property === "text-decoration-thickness") {
      textDecorationLonghandUsed = true;
      setDeclarationSlot(textDecorationThickness, declaration.value, declaration.important);
    } else if (property === "white-space-collapse") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        whiteSpaceLonghandUsed = true;
        setScalarDeclarationSlot(whiteSpaceCollapse, scalar, declaration.important);
      }
    } else if (property === "text-wrap-mode") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        whiteSpaceLonghandUsed = true;
        setScalarDeclarationSlot(textWrapMode, scalar, declaration.important);
      }
    } else if (property === "text-wrap-style") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        whiteSpaceLonghandUsed = true;
        setScalarDeclarationSlot(textWrapStyle, scalar, declaration.important);
      }
    } else if (property === "overflow-wrap" || property === "word-wrap") {
      setDeclarationSlot(overflowWrap, declaration.value, declaration.important);
      overflowWrapAliasUsed = true;
    }
    order += 1;
  }
  if (fontShorthandUsed) {
    pushDerivedSlot(derived, "font-family", fontFamily);
    pushDerivedSlot(derived, "font-size", fontSize);
    pushDerivedSlot(derived, "font-style", fontStyle);
    pushDerivedSlot(derived, "font-weight", fontWeight);
    pushDerivedSlot(derived, "font-stretch", fontStretch);
    pushDerivedSlot(derived, "font-width", fontWidth);
    pushDerivedSlot(derived, "line-height", lineHeight);
  }
  if (fontVariantShorthandUsed) {
    pushDerivedSlot(derived, "font-variant-ligatures", fontVariantLigatures);
    pushDerivedSlot(derived, "font-variant-caps", fontVariantCaps);
    pushDerivedSlot(derived, "font-variant-numeric", fontVariantNumeric);
    pushDerivedSlot(derived, "font-variant-east-asian", fontVariantEastAsian);
    pushDerivedSlot(derived, "font-variant-position", fontVariantPosition);
    pushDerivedSlot(derived, "font-variant-alternates", fontVariantAlternates);
  }
  if (fontVariantLonghandUsed) {
    const ligatures = fontVariantLigatures.value === undefined ? normal : fontVariantLigatures.value;
    const caps = fontVariantCaps.value === undefined ? normal : fontVariantCaps.value;
    const numeric = fontVariantNumeric.value === undefined ? normal : fontVariantNumeric.value;
    const eastAsian = fontVariantEastAsian.value === undefined ? normal : fontVariantEastAsian.value;
    const position = fontVariantPosition.value === undefined ? normal : fontVariantPosition.value;
    const alternates = fontVariantAlternates.value === undefined ? normal : fontVariantAlternates.value;
    const value = fontVariantShorthandFromLonghands(
      ligatures,
      caps,
      numeric,
      eastAsian,
      position,
      alternates,
    );
    derived.push(
      createDeclaration(
        "font-variant",
        valueRawValue(value),
        value,
        fontVariantLigatures.important ||
          fontVariantCaps.important ||
          fontVariantNumeric.important ||
          fontVariantEastAsian.important ||
          fontVariantPosition.important ||
          fontVariantAlternates.important,
      ),
    );
  }
  if (fontSynthesisShorthandUsed) {
    pushDerivedSlot(derived, "font-synthesis-weight", fontSynthesisWeight);
    pushDerivedSlot(derived, "font-synthesis-style", fontSynthesisStyle);
    pushDerivedSlot(derived, "font-synthesis-small-caps", fontSynthesisSmallCaps);
    pushDerivedSlot(derived, "font-synthesis-position", fontSynthesisPosition);
  }
  if (fontSynthesisLonghandUsed) {
    const weight = scalarFromValue(fontSynthesisWeight.value === undefined ? auto : fontSynthesisWeight.value);
    const style = scalarFromValue(fontSynthesisStyle.value === undefined ? auto : fontSynthesisStyle.value);
    const smallCaps = scalarFromValue(fontSynthesisSmallCaps.value === undefined ? auto : fontSynthesisSmallCaps.value);
    const position = scalarFromValue(fontSynthesisPosition.value === undefined ? auto : fontSynthesisPosition.value);
    if (
      weight !== undefined &&
      style !== undefined &&
      smallCaps !== undefined &&
      position !== undefined
    ) {
      const value = fontSynthesisShorthandFromLonghands(weight, style, smallCaps, position);
      derived.push(
        createDeclaration(
          "font-synthesis",
          valueRawValue(value),
          value,
          fontSynthesisWeight.important ||
            fontSynthesisStyle.important ||
            fontSynthesisSmallCaps.important ||
            fontSynthesisPosition.important,
        ),
      );
    }
  }
  if (textDecorationShorthandUsed) {
    pushDerivedSlot(derived, "text-decoration-line", textDecorationLine);
    pushDerivedSlot(derived, "text-decoration-style", textDecorationStyle);
    pushDerivedSlot(derived, "text-decoration-color", textDecorationColor);
    pushDerivedSlot(derived, "text-decoration-thickness", textDecorationThickness);
  }
  if (whiteSpaceShorthandUsed) {
    pushDerivedSlot(derived, "white-space-collapse", whiteSpaceCollapse);
    pushDerivedSlot(derived, "text-wrap-mode", textWrapMode);
    pushDerivedSlot(derived, "text-wrap-style", textWrapStyle);
  }
  if (whiteSpaceLonghandUsed) {
    const collapse = scalarFromValue(whiteSpaceCollapse.value === undefined
      ? declarationKeyword("collapse")
      : whiteSpaceCollapse.value);
    const wrapMode = scalarFromValue(textWrapMode.value === undefined
      ? declarationKeyword("wrap")
      : textWrapMode.value);
    const wrapStyle = scalarFromValue(textWrapStyle.value === undefined
      ? auto
      : textWrapStyle.value);
    if (collapse !== undefined && wrapMode !== undefined && wrapStyle !== undefined) {
      const value = whiteSpaceShorthandFromLonghands(collapse, wrapMode, wrapStyle);
      derived.push(
        createDeclaration(
          "white-space",
          valueRawValue(value),
          value,
          whiteSpaceCollapse.important ||
            textWrapMode.important ||
            textWrapStyle.important,
        ),
      );
    }
  }
  if (overflowWrapAliasUsed) {
    pushDerivedSlot(derived, "overflow-wrap", overflowWrap);
    pushDerivedSlot(derived, "word-wrap", overflowWrap);
  }
  return derived;
}

export function deriveCascadeDeclarations(
  declarations: Declaration[],
): Declaration[] {
  const derived: Declaration[] = [];
  let marginTop: ParsedScalarValue | undefined = undefined;
  let marginRight: ParsedScalarValue | undefined = undefined;
  let marginBottom: ParsedScalarValue | undefined = undefined;
  let marginLeft: ParsedScalarValue | undefined = undefined;
  let marginTopImportant = false;
  let marginRightImportant = false;
  let marginBottomImportant = false;
  let marginLeftImportant = false;
  let paddingTop: ParsedScalarValue | undefined = undefined;
  let paddingRight: ParsedScalarValue | undefined = undefined;
  let paddingBottom: ParsedScalarValue | undefined = undefined;
  let paddingLeft: ParsedScalarValue | undefined = undefined;
  let paddingTopImportant = false;
  let paddingRightImportant = false;
  let paddingBottomImportant = false;
  let paddingLeftImportant = false;
  let scrollPaddingTop: ParsedScalarValue | undefined = undefined;
  let scrollPaddingRight: ParsedScalarValue | undefined = undefined;
  let scrollPaddingBottom: ParsedScalarValue | undefined = undefined;
  let scrollPaddingLeft: ParsedScalarValue | undefined = undefined;
  let scrollPaddingTopImportant = false;
  let scrollPaddingRightImportant = false;
  let scrollPaddingBottomImportant = false;
  let scrollPaddingLeftImportant = false;
  let scrollMarginTop: ParsedScalarValue | undefined = undefined;
  let scrollMarginRight: ParsedScalarValue | undefined = undefined;
  let scrollMarginBottom: ParsedScalarValue | undefined = undefined;
  let scrollMarginLeft: ParsedScalarValue | undefined = undefined;
  let scrollMarginTopImportant = false;
  let scrollMarginRightImportant = false;
  let scrollMarginBottomImportant = false;
  let scrollMarginLeftImportant = false;
  let borderWidthTop: ParsedScalarValue | undefined = undefined;
  let borderWidthRight: ParsedScalarValue | undefined = undefined;
  let borderWidthBottom: ParsedScalarValue | undefined = undefined;
  let borderWidthLeft: ParsedScalarValue | undefined = undefined;
  let borderWidthTopImportant = false;
  let borderWidthRightImportant = false;
  let borderWidthBottomImportant = false;
  let borderWidthLeftImportant = false;
  let borderColorTop: ParsedScalarValue | undefined = undefined;
  let borderColorRight: ParsedScalarValue | undefined = undefined;
  let borderColorBottom: ParsedScalarValue | undefined = undefined;
  let borderColorLeft: ParsedScalarValue | undefined = undefined;
  let borderColorTopImportant = false;
  let borderColorRightImportant = false;
  let borderColorBottomImportant = false;
  let borderColorLeftImportant = false;
  let borderStyleTop: ParsedScalarValue | undefined = undefined;
  let borderStyleRight: ParsedScalarValue | undefined = undefined;
  let borderStyleBottom: ParsedScalarValue | undefined = undefined;
  let borderStyleLeft: ParsedScalarValue | undefined = undefined;
  let borderStyleTopImportant = false;
  let borderStyleRightImportant = false;
  let borderStyleBottomImportant = false;
  let borderStyleLeftImportant = false;
  let borderRadiusTopLeft: BorderRadiusCorner | undefined = undefined;
  let borderRadiusTopRight: BorderRadiusCorner | undefined = undefined;
  let borderRadiusBottomRight: BorderRadiusCorner | undefined = undefined;
  let borderRadiusBottomLeft: BorderRadiusCorner | undefined = undefined;
  let borderRadiusTopLeftImportant = false;
  let borderRadiusTopRightImportant = false;
  let borderRadiusBottomRightImportant = false;
  let borderRadiusBottomLeftImportant = false;
  let borderImageSource: ParsedValue | undefined = undefined;
  let borderImageSlice: ParsedValue | undefined = undefined;
  let borderImageWidth: ParsedValue | undefined = undefined;
  let borderImageOutset: ParsedValue | undefined = undefined;
  let borderImageRepeat: ParsedValue | undefined = undefined;
  let borderImageSourceImportant = false;
  let borderImageSliceImportant = false;
  let borderImageWidthImportant = false;
  let borderImageOutsetImportant = false;
  let borderImageRepeatImportant = false;
  let rowGap: ParsedScalarValue | undefined = undefined;
  let columnGap: ParsedScalarValue | undefined = undefined;
  let rowGapImportant = false;
  let columnGapImportant = false;
  let flexGrow: ParsedScalarValue | undefined = undefined;
  let flexShrink: ParsedScalarValue | undefined = undefined;
  let flexBasis: ParsedScalarValue | undefined = undefined;
  let flexDirection: ParsedScalarValue | undefined = undefined;
  let flexWrap: ParsedScalarValue | undefined = undefined;
  let overflowX: ParsedScalarValue | undefined = undefined;
  let overflowY: ParsedScalarValue | undefined = undefined;
  let overscrollBehaviorX: ParsedScalarValue | undefined = undefined;
  let overscrollBehaviorY: ParsedScalarValue | undefined = undefined;
  let flexGrowImportant = false;
  let flexShrinkImportant = false;
  let flexBasisImportant = false;
  let flexDirectionImportant = false;
  let flexWrapImportant = false;
  let overflowXImportant = false;
  let overflowYImportant = false;
  let overscrollBehaviorXImportant = false;
  let overscrollBehaviorYImportant = false;
  let marginSideUsed = false;
  let marginShorthandUsed = false;
  let paddingSideUsed = false;
  let scrollPaddingSideUsed = false;
  let scrollPaddingShorthandUsed = false;
  let scrollMarginSideUsed = false;
  let scrollMarginShorthandUsed = false;
  let borderSideUsed = false;
  let gapAxisUsed = false;
  let flexShorthandUsed = false;
  let flexFlowUsed = false;
  let borderImageShorthandUsed = false;
  let overflowShorthandUsed = false;
  let overflowAxisUsed = false;
  let overscrollBehaviorShorthandUsed = false;
  let overscrollBehaviorAxisUsed = false;
  let order = 0;
  while (order < declarations.length) {
    const declaration = declarations[order]!;
    const property = declaration.property;
    if (property === "margin") {
      marginShorthandUsed = true;
      const items = boxItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (
          shouldReplaceSlot(
            marginTop,
            marginTopImportant,
            declaration.important,
          )
        ) {
          marginTop = items[0]!;
          marginTopImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            marginRight,
            marginRightImportant,
            declaration.important,
          )
        ) {
          marginRight = items[1]!;
          marginRightImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            marginBottom,
            marginBottomImportant,
            declaration.important,
          )
        ) {
          marginBottom = items[2]!;
          marginBottomImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            marginLeft,
            marginLeftImportant,
            declaration.important,
          )
        ) {
          marginLeft = items[3]!;
          marginLeftImportant = declaration.important;
        }
      }
    } else if (isMarginSideProperty(property)) {
      const scalar = scalarFromValue(declaration.value);
      const side = marginSideIndex(property);
      if (scalar !== undefined && side >= 0) {
        if (
          side === 0 &&
          shouldReplaceSlot(
            marginTop,
            marginTopImportant,
            declaration.important,
          )
        ) {
          marginTop = scalar;
          marginTopImportant = declaration.important;
        } else if (
          side === 1 &&
          shouldReplaceSlot(
            marginRight,
            marginRightImportant,
            declaration.important,
          )
        ) {
          marginRight = scalar;
          marginRightImportant = declaration.important;
        } else if (
          side === 2 &&
          shouldReplaceSlot(
            marginBottom,
            marginBottomImportant,
            declaration.important,
          )
        ) {
          marginBottom = scalar;
          marginBottomImportant = declaration.important;
        } else if (
          side === 3 &&
          shouldReplaceSlot(
            marginLeft,
            marginLeftImportant,
            declaration.important,
          )
        ) {
          marginLeft = scalar;
          marginLeftImportant = declaration.important;
        }
        marginSideUsed = true;
      }
    } else if (property === "padding") {
      const items = boxItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (
          shouldReplaceSlot(
            paddingTop,
            paddingTopImportant,
            declaration.important,
          )
        ) {
          paddingTop = items[0]!;
          paddingTopImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            paddingRight,
            paddingRightImportant,
            declaration.important,
          )
        ) {
          paddingRight = items[1]!;
          paddingRightImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            paddingBottom,
            paddingBottomImportant,
            declaration.important,
          )
        ) {
          paddingBottom = items[2]!;
          paddingBottomImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            paddingLeft,
            paddingLeftImportant,
            declaration.important,
          )
        ) {
          paddingLeft = items[3]!;
          paddingLeftImportant = declaration.important;
        }
      }
    } else if (isPaddingSideProperty(property)) {
      const scalar = scalarFromValue(declaration.value);
      const side = paddingSideIndex(property);
      if (scalar !== undefined && side >= 0) {
        if (
          side === 0 &&
          shouldReplaceSlot(
            paddingTop,
            paddingTopImportant,
            declaration.important,
          )
        ) {
          paddingTop = scalar;
          paddingTopImportant = declaration.important;
        } else if (
          side === 1 &&
          shouldReplaceSlot(
            paddingRight,
            paddingRightImportant,
            declaration.important,
          )
        ) {
          paddingRight = scalar;
          paddingRightImportant = declaration.important;
        } else if (
          side === 2 &&
          shouldReplaceSlot(
            paddingBottom,
            paddingBottomImportant,
            declaration.important,
          )
        ) {
          paddingBottom = scalar;
          paddingBottomImportant = declaration.important;
        } else if (
          side === 3 &&
          shouldReplaceSlot(
            paddingLeft,
            paddingLeftImportant,
            declaration.important,
          )
        ) {
          paddingLeft = scalar;
          paddingLeftImportant = declaration.important;
        }
        paddingSideUsed = true;
      }
    } else if (property === "scroll-padding") {
      scrollPaddingShorthandUsed = true;
      const items = boxItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (shouldReplaceSlot(scrollPaddingTop, scrollPaddingTopImportant, declaration.important)) {
          scrollPaddingTop = items[0]!;
          scrollPaddingTopImportant = declaration.important;
        }
        if (shouldReplaceSlot(scrollPaddingRight, scrollPaddingRightImportant, declaration.important)) {
          scrollPaddingRight = items[1]!;
          scrollPaddingRightImportant = declaration.important;
        }
        if (shouldReplaceSlot(scrollPaddingBottom, scrollPaddingBottomImportant, declaration.important)) {
          scrollPaddingBottom = items[2]!;
          scrollPaddingBottomImportant = declaration.important;
        }
        if (shouldReplaceSlot(scrollPaddingLeft, scrollPaddingLeftImportant, declaration.important)) {
          scrollPaddingLeft = items[3]!;
          scrollPaddingLeftImportant = declaration.important;
        }
      }
    } else if (isScrollPaddingSideProperty(property)) {
      const scalar = scalarFromValue(declaration.value);
      const side = scrollPaddingSideIndex(property);
      if (scalar !== undefined && side >= 0) {
        if (
          side === 0 &&
          shouldReplaceSlot(scrollPaddingTop, scrollPaddingTopImportant, declaration.important)
        ) {
          scrollPaddingTop = scalar;
          scrollPaddingTopImportant = declaration.important;
        } else if (
          side === 1 &&
          shouldReplaceSlot(scrollPaddingRight, scrollPaddingRightImportant, declaration.important)
        ) {
          scrollPaddingRight = scalar;
          scrollPaddingRightImportant = declaration.important;
        } else if (
          side === 2 &&
          shouldReplaceSlot(scrollPaddingBottom, scrollPaddingBottomImportant, declaration.important)
        ) {
          scrollPaddingBottom = scalar;
          scrollPaddingBottomImportant = declaration.important;
        } else if (
          side === 3 &&
          shouldReplaceSlot(scrollPaddingLeft, scrollPaddingLeftImportant, declaration.important)
        ) {
          scrollPaddingLeft = scalar;
          scrollPaddingLeftImportant = declaration.important;
        }
        scrollPaddingSideUsed = true;
      }
    } else if (property === "scroll-margin") {
      scrollMarginShorthandUsed = true;
      const items = boxItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (shouldReplaceSlot(scrollMarginTop, scrollMarginTopImportant, declaration.important)) {
          scrollMarginTop = items[0]!;
          scrollMarginTopImportant = declaration.important;
        }
        if (shouldReplaceSlot(scrollMarginRight, scrollMarginRightImportant, declaration.important)) {
          scrollMarginRight = items[1]!;
          scrollMarginRightImportant = declaration.important;
        }
        if (shouldReplaceSlot(scrollMarginBottom, scrollMarginBottomImportant, declaration.important)) {
          scrollMarginBottom = items[2]!;
          scrollMarginBottomImportant = declaration.important;
        }
        if (shouldReplaceSlot(scrollMarginLeft, scrollMarginLeftImportant, declaration.important)) {
          scrollMarginLeft = items[3]!;
          scrollMarginLeftImportant = declaration.important;
        }
      }
    } else if (isScrollMarginSideProperty(property)) {
      const scalar = scalarFromValue(declaration.value);
      const side = scrollMarginSideIndex(property);
      if (scalar !== undefined && side >= 0) {
        if (
          side === 0 &&
          shouldReplaceSlot(scrollMarginTop, scrollMarginTopImportant, declaration.important)
        ) {
          scrollMarginTop = scalar;
          scrollMarginTopImportant = declaration.important;
        } else if (
          side === 1 &&
          shouldReplaceSlot(scrollMarginRight, scrollMarginRightImportant, declaration.important)
        ) {
          scrollMarginRight = scalar;
          scrollMarginRightImportant = declaration.important;
        } else if (
          side === 2 &&
          shouldReplaceSlot(scrollMarginBottom, scrollMarginBottomImportant, declaration.important)
        ) {
          scrollMarginBottom = scalar;
          scrollMarginBottomImportant = declaration.important;
        } else if (
          side === 3 &&
          shouldReplaceSlot(scrollMarginLeft, scrollMarginLeftImportant, declaration.important)
        ) {
          scrollMarginLeft = scalar;
          scrollMarginLeftImportant = declaration.important;
        }
        scrollMarginSideUsed = true;
      }
    } else if (property === "border-width") {
      const items = boxItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (
          shouldReplaceSlot(
            borderWidthTop,
            borderWidthTopImportant,
            declaration.important,
          )
        ) {
          borderWidthTop = items[0]!;
          borderWidthTopImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderWidthRight,
            borderWidthRightImportant,
            declaration.important,
          )
        ) {
          borderWidthRight = items[1]!;
          borderWidthRightImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderWidthBottom,
            borderWidthBottomImportant,
            declaration.important,
          )
        ) {
          borderWidthBottom = items[2]!;
          borderWidthBottomImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderWidthLeft,
            borderWidthLeftImportant,
            declaration.important,
          )
        ) {
          borderWidthLeft = items[3]!;
          borderWidthLeftImportant = declaration.important;
        }
      }
    } else if (isBorderWidthSideProperty(property)) {
      const scalar = scalarFromValue(declaration.value);
      const side = borderWidthSideIndex(property);
      if (scalar !== undefined && side >= 0) {
        if (
          side === 0 &&
          shouldReplaceSlot(
            borderWidthTop,
            borderWidthTopImportant,
            declaration.important,
          )
        ) {
          borderWidthTop = scalar;
          borderWidthTopImportant = declaration.important;
        } else if (
          side === 1 &&
          shouldReplaceSlot(
            borderWidthRight,
            borderWidthRightImportant,
            declaration.important,
          )
        ) {
          borderWidthRight = scalar;
          borderWidthRightImportant = declaration.important;
        } else if (
          side === 2 &&
          shouldReplaceSlot(
            borderWidthBottom,
            borderWidthBottomImportant,
            declaration.important,
          )
        ) {
          borderWidthBottom = scalar;
          borderWidthBottomImportant = declaration.important;
        } else if (
          side === 3 &&
          shouldReplaceSlot(
            borderWidthLeft,
            borderWidthLeftImportant,
            declaration.important,
          )
        ) {
          borderWidthLeft = scalar;
          borderWidthLeftImportant = declaration.important;
        }
        borderSideUsed = true;
      }
    } else if (property === "border-color") {
      const items = boxItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (
          shouldReplaceSlot(
            borderColorTop,
            borderColorTopImportant,
            declaration.important,
          )
        ) {
          borderColorTop = items[0]!;
          borderColorTopImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderColorRight,
            borderColorRightImportant,
            declaration.important,
          )
        ) {
          borderColorRight = items[1]!;
          borderColorRightImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderColorBottom,
            borderColorBottomImportant,
            declaration.important,
          )
        ) {
          borderColorBottom = items[2]!;
          borderColorBottomImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderColorLeft,
            borderColorLeftImportant,
            declaration.important,
          )
        ) {
          borderColorLeft = items[3]!;
          borderColorLeftImportant = declaration.important;
        }
      }
    } else if (isBorderColorSideProperty(property)) {
      const scalar = scalarFromValue(declaration.value);
      const side = borderColorSideIndex(property);
      if (scalar !== undefined && side >= 0) {
        if (
          side === 0 &&
          shouldReplaceSlot(
            borderColorTop,
            borderColorTopImportant,
            declaration.important,
          )
        ) {
          borderColorTop = scalar;
          borderColorTopImportant = declaration.important;
        } else if (
          side === 1 &&
          shouldReplaceSlot(
            borderColorRight,
            borderColorRightImportant,
            declaration.important,
          )
        ) {
          borderColorRight = scalar;
          borderColorRightImportant = declaration.important;
        } else if (
          side === 2 &&
          shouldReplaceSlot(
            borderColorBottom,
            borderColorBottomImportant,
            declaration.important,
          )
        ) {
          borderColorBottom = scalar;
          borderColorBottomImportant = declaration.important;
        } else if (
          side === 3 &&
          shouldReplaceSlot(
            borderColorLeft,
            borderColorLeftImportant,
            declaration.important,
          )
        ) {
          borderColorLeft = scalar;
          borderColorLeftImportant = declaration.important;
        }
        borderSideUsed = true;
      }
    } else if (property === "border-style") {
      const items = boxItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (
          shouldReplaceSlot(
            borderStyleTop,
            borderStyleTopImportant,
            declaration.important,
          )
        ) {
          borderStyleTop = items[0]!;
          borderStyleTopImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderStyleRight,
            borderStyleRightImportant,
            declaration.important,
          )
        ) {
          borderStyleRight = items[1]!;
          borderStyleRightImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderStyleBottom,
            borderStyleBottomImportant,
            declaration.important,
          )
        ) {
          borderStyleBottom = items[2]!;
          borderStyleBottomImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderStyleLeft,
            borderStyleLeftImportant,
            declaration.important,
          )
        ) {
          borderStyleLeft = items[3]!;
          borderStyleLeftImportant = declaration.important;
        }
      }
    } else if (isBorderStyleSideProperty(property)) {
      const scalar = scalarFromValue(declaration.value);
      const side = borderStyleSideIndex(property);
      if (scalar !== undefined && side >= 0) {
        if (
          side === 0 &&
          shouldReplaceSlot(
            borderStyleTop,
            borderStyleTopImportant,
            declaration.important,
          )
        ) {
          borderStyleTop = scalar;
          borderStyleTopImportant = declaration.important;
        } else if (
          side === 1 &&
          shouldReplaceSlot(
            borderStyleRight,
            borderStyleRightImportant,
            declaration.important,
          )
        ) {
          borderStyleRight = scalar;
          borderStyleRightImportant = declaration.important;
        } else if (
          side === 2 &&
          shouldReplaceSlot(
            borderStyleBottom,
            borderStyleBottomImportant,
            declaration.important,
          )
        ) {
          borderStyleBottom = scalar;
          borderStyleBottomImportant = declaration.important;
        } else if (
          side === 3 &&
          shouldReplaceSlot(
            borderStyleLeft,
            borderStyleLeftImportant,
            declaration.important,
          )
        ) {
          borderStyleLeft = scalar;
          borderStyleLeftImportant = declaration.important;
        }
        borderSideUsed = true;
      }
    } else if (property === "border-radius") {
      const corners = borderRadiusCornersFromValue(declaration.value);
      if (corners !== undefined) {
        if (
          shouldReplaceSlot(
            borderRadiusTopLeft === undefined
              ? undefined
              : borderRadiusTopLeft.horizontal,
            borderRadiusTopLeftImportant,
            declaration.important,
          )
        ) {
          borderRadiusTopLeft = corners[0]!;
          borderRadiusTopLeftImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderRadiusTopRight === undefined
              ? undefined
              : borderRadiusTopRight.horizontal,
            borderRadiusTopRightImportant,
            declaration.important,
          )
        ) {
          borderRadiusTopRight = corners[1]!;
          borderRadiusTopRightImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderRadiusBottomRight === undefined
              ? undefined
              : borderRadiusBottomRight.horizontal,
            borderRadiusBottomRightImportant,
            declaration.important,
          )
        ) {
          borderRadiusBottomRight = corners[2]!;
          borderRadiusBottomRightImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            borderRadiusBottomLeft === undefined
              ? undefined
              : borderRadiusBottomLeft.horizontal,
            borderRadiusBottomLeftImportant,
            declaration.important,
          )
        ) {
          borderRadiusBottomLeft = corners[3]!;
          borderRadiusBottomLeftImportant = declaration.important;
        }
      }
    } else if (isBorderRadiusCornerProperty(property)) {
      const cornerValue = borderRadiusCornerFromValue(declaration.value);
      const corner = borderRadiusCornerIndex(property);
      if (cornerValue !== undefined && corner >= 0) {
        if (
          corner === 0 &&
          shouldReplaceSlot(
            borderRadiusTopLeft === undefined
              ? undefined
              : borderRadiusTopLeft.horizontal,
            borderRadiusTopLeftImportant,
            declaration.important,
          )
        ) {
          borderRadiusTopLeft = cornerValue;
          borderRadiusTopLeftImportant = declaration.important;
        } else if (
          corner === 1 &&
          shouldReplaceSlot(
            borderRadiusTopRight === undefined
              ? undefined
              : borderRadiusTopRight.horizontal,
            borderRadiusTopRightImportant,
            declaration.important,
          )
        ) {
          borderRadiusTopRight = cornerValue;
          borderRadiusTopRightImportant = declaration.important;
        } else if (
          corner === 2 &&
          shouldReplaceSlot(
            borderRadiusBottomRight === undefined
              ? undefined
              : borderRadiusBottomRight.horizontal,
            borderRadiusBottomRightImportant,
            declaration.important,
          )
        ) {
          borderRadiusBottomRight = cornerValue;
          borderRadiusBottomRightImportant = declaration.important;
        } else if (
          corner === 3 &&
          shouldReplaceSlot(
            borderRadiusBottomLeft === undefined
              ? undefined
              : borderRadiusBottomLeft.horizontal,
            borderRadiusBottomLeftImportant,
            declaration.important,
          )
        ) {
          borderRadiusBottomLeft = cornerValue;
          borderRadiusBottomLeftImportant = declaration.important;
        }
        borderSideUsed = true;
      }
    } else if (
      property === "border" ||
      isBorderSideShorthandProperty(property)
    ) {
      const border = parseBorderComponents(declaration.rawValue);
      const borderWidth = border.width;
      const borderColor = border.color;
      const borderStyle = border.style;
      const side =
        property === "border" ? -1 : borderSideIndex(property);
      if (borderWidth !== undefined) {
        if (side < 0) {
          if (
            shouldReplaceSlot(
              borderWidthTop,
              borderWidthTopImportant,
              declaration.important,
            )
          ) {
            borderWidthTop = borderWidth;
            borderWidthTopImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderWidthRight,
              borderWidthRightImportant,
              declaration.important,
            )
          ) {
            borderWidthRight = borderWidth;
            borderWidthRightImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderWidthBottom,
              borderWidthBottomImportant,
              declaration.important,
            )
          ) {
            borderWidthBottom = borderWidth;
            borderWidthBottomImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderWidthLeft,
              borderWidthLeftImportant,
              declaration.important,
            )
          ) {
            borderWidthLeft = borderWidth;
            borderWidthLeftImportant = declaration.important;
          }
        } else {
          if (
            side === 0 &&
            shouldReplaceSlot(
              borderWidthTop,
              borderWidthTopImportant,
              declaration.important,
            )
          ) {
            borderWidthTop = borderWidth;
            borderWidthTopImportant = declaration.important;
          } else if (
            side === 1 &&
            shouldReplaceSlot(
              borderWidthRight,
              borderWidthRightImportant,
              declaration.important,
            )
          ) {
            borderWidthRight = borderWidth;
            borderWidthRightImportant = declaration.important;
          } else if (
            side === 2 &&
            shouldReplaceSlot(
              borderWidthBottom,
              borderWidthBottomImportant,
              declaration.important,
            )
          ) {
            borderWidthBottom = borderWidth;
            borderWidthBottomImportant = declaration.important;
          } else if (
            side === 3 &&
            shouldReplaceSlot(
              borderWidthLeft,
              borderWidthLeftImportant,
              declaration.important,
            )
          ) {
            borderWidthLeft = borderWidth;
            borderWidthLeftImportant = declaration.important;
          }
          borderSideUsed = true;
        }
      }
      if (borderColor !== undefined) {
        if (side < 0) {
          if (
            shouldReplaceSlot(
              borderColorTop,
              borderColorTopImportant,
              declaration.important,
            )
          ) {
            borderColorTop = borderColor;
            borderColorTopImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderColorRight,
              borderColorRightImportant,
              declaration.important,
            )
          ) {
            borderColorRight = borderColor;
            borderColorRightImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderColorBottom,
              borderColorBottomImportant,
              declaration.important,
            )
          ) {
            borderColorBottom = borderColor;
            borderColorBottomImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderColorLeft,
              borderColorLeftImportant,
              declaration.important,
            )
          ) {
            borderColorLeft = borderColor;
            borderColorLeftImportant = declaration.important;
          }
        } else {
          if (
            side === 0 &&
            shouldReplaceSlot(
              borderColorTop,
              borderColorTopImportant,
              declaration.important,
            )
          ) {
            borderColorTop = borderColor;
            borderColorTopImportant = declaration.important;
          } else if (
            side === 1 &&
            shouldReplaceSlot(
              borderColorRight,
              borderColorRightImportant,
              declaration.important,
            )
          ) {
            borderColorRight = borderColor;
            borderColorRightImportant = declaration.important;
          } else if (
            side === 2 &&
            shouldReplaceSlot(
              borderColorBottom,
              borderColorBottomImportant,
              declaration.important,
            )
          ) {
            borderColorBottom = borderColor;
            borderColorBottomImportant = declaration.important;
          } else if (
            side === 3 &&
            shouldReplaceSlot(
              borderColorLeft,
              borderColorLeftImportant,
              declaration.important,
            )
          ) {
            borderColorLeft = borderColor;
            borderColorLeftImportant = declaration.important;
          }
          borderSideUsed = true;
        }
      }
      if (borderStyle !== undefined) {
        if (side < 0) {
          if (
            shouldReplaceSlot(
              borderStyleTop,
              borderStyleTopImportant,
              declaration.important,
            )
          ) {
            borderStyleTop = borderStyle;
            borderStyleTopImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderStyleRight,
              borderStyleRightImportant,
              declaration.important,
            )
          ) {
            borderStyleRight = borderStyle;
            borderStyleRightImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderStyleBottom,
              borderStyleBottomImportant,
              declaration.important,
            )
          ) {
            borderStyleBottom = borderStyle;
            borderStyleBottomImportant = declaration.important;
          }
          if (
            shouldReplaceSlot(
              borderStyleLeft,
              borderStyleLeftImportant,
              declaration.important,
            )
          ) {
            borderStyleLeft = borderStyle;
            borderStyleLeftImportant = declaration.important;
          }
        } else {
          if (
            side === 0 &&
            shouldReplaceSlot(
              borderStyleTop,
              borderStyleTopImportant,
              declaration.important,
            )
          ) {
            borderStyleTop = borderStyle;
            borderStyleTopImportant = declaration.important;
          } else if (
            side === 1 &&
            shouldReplaceSlot(
              borderStyleRight,
              borderStyleRightImportant,
              declaration.important,
            )
          ) {
            borderStyleRight = borderStyle;
            borderStyleRightImportant = declaration.important;
          } else if (
            side === 2 &&
            shouldReplaceSlot(
              borderStyleBottom,
              borderStyleBottomImportant,
              declaration.important,
            )
          ) {
            borderStyleBottom = borderStyle;
            borderStyleBottomImportant = declaration.important;
          } else if (
            side === 3 &&
            shouldReplaceSlot(
              borderStyleLeft,
              borderStyleLeftImportant,
              declaration.important,
            )
          ) {
            borderStyleLeft = borderStyle;
            borderStyleLeftImportant = declaration.important;
          }
          borderSideUsed = true;
        }
      }
      if (property === "border") borderSideUsed = true;
    } else if (property === "border-image") {
      borderImageShorthandUsed = true;
      const borderImage = parseBorderImageComponents(
        declaration.rawValue,
      );
      const source =
        borderImage.source === undefined
          ? initialBorderImageSource()
          : borderImage.source;
      const slice =
        borderImage.slice === undefined
          ? initialBorderImageSlice()
          : borderImage.slice;
      const width =
        borderImage.width === undefined
          ? initialBorderImageWidth()
          : borderImage.width;
      const outset =
        borderImage.outset === undefined
          ? initialBorderImageOutset()
          : borderImage.outset;
      const repeat =
        borderImage.repeat === undefined
          ? initialBorderImageRepeat()
          : borderImage.repeat;
      if (
        shouldReplaceSlot(
          borderImageSource,
          borderImageSourceImportant,
          declaration.important,
        )
      ) {
        borderImageSource = source;
        borderImageSourceImportant = declaration.important;
      }
      if (
        shouldReplaceSlot(
          borderImageSlice,
          borderImageSliceImportant,
          declaration.important,
        )
      ) {
        borderImageSlice = slice;
        borderImageSliceImportant = declaration.important;
      }
      if (
        shouldReplaceSlot(
          borderImageWidth,
          borderImageWidthImportant,
          declaration.important,
        )
      ) {
        borderImageWidth = width;
        borderImageWidthImportant = declaration.important;
      }
      if (
        shouldReplaceSlot(
          borderImageOutset,
          borderImageOutsetImportant,
          declaration.important,
        )
      ) {
        borderImageOutset = outset;
        borderImageOutsetImportant = declaration.important;
      }
      if (
        shouldReplaceSlot(
          borderImageRepeat,
          borderImageRepeatImportant,
          declaration.important,
        )
      ) {
        borderImageRepeat = repeat;
        borderImageRepeatImportant = declaration.important;
      }
    } else if (property === "border-image-source") {
      if (
        shouldReplaceSlot(
          borderImageSource,
          borderImageSourceImportant,
          declaration.important,
        )
      ) {
        borderImageSource = declaration.value;
        borderImageSourceImportant = declaration.important;
      }
    } else if (property === "border-image-slice") {
      if (
        shouldReplaceSlot(
          borderImageSlice,
          borderImageSliceImportant,
          declaration.important,
        )
      ) {
        borderImageSlice = declaration.value;
        borderImageSliceImportant = declaration.important;
      }
    } else if (property === "border-image-width") {
      if (
        shouldReplaceSlot(
          borderImageWidth,
          borderImageWidthImportant,
          declaration.important,
        )
      ) {
        borderImageWidth = declaration.value;
        borderImageWidthImportant = declaration.important;
      }
    } else if (property === "border-image-outset") {
      if (
        shouldReplaceSlot(
          borderImageOutset,
          borderImageOutsetImportant,
          declaration.important,
        )
      ) {
        borderImageOutset = declaration.value;
        borderImageOutsetImportant = declaration.important;
      }
    } else if (property === "border-image-repeat") {
      if (
        shouldReplaceSlot(
          borderImageRepeat,
          borderImageRepeatImportant,
          declaration.important,
        )
      ) {
        borderImageRepeat = declaration.value;
        borderImageRepeatImportant = declaration.important;
      }
    } else if (property === "gap") {
      const gapItems = gapItemsFromValue(declaration.value);
      if (gapItems !== undefined) {
        if (
          shouldReplaceSlot(
            rowGap,
            rowGapImportant,
            declaration.important,
          )
        ) {
          rowGap = gapItems[0]!;
          rowGapImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            columnGap,
            columnGapImportant,
            declaration.important,
          )
        ) {
          columnGap = gapItems[1]!;
          columnGapImportant = declaration.important;
        }
      }
    } else if (property === "row-gap" || property === "column-gap") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        if (
          property === "row-gap" &&
          shouldReplaceSlot(
            rowGap,
            rowGapImportant,
            declaration.important,
          )
        ) {
          rowGap = scalar;
          rowGapImportant = declaration.important;
        } else if (
          shouldReplaceSlot(
            columnGap,
            columnGapImportant,
            declaration.important,
          )
        ) {
          columnGap = scalar;
          columnGapImportant = declaration.important;
        }
        gapAxisUsed = true;
      }
    } else if (property === "overflow") {
      overflowShorthandUsed = true;
      const items = axisItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (shouldReplaceSlot(overflowX, overflowXImportant, declaration.important)) {
          overflowX = items[0]!;
          overflowXImportant = declaration.important;
        }
        if (shouldReplaceSlot(overflowY, overflowYImportant, declaration.important)) {
          overflowY = items[1]!;
          overflowYImportant = declaration.important;
        }
      }
    } else if (property === "overflow-x" || property === "overflow-y") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        if (
          property === "overflow-x" &&
          shouldReplaceSlot(overflowX, overflowXImportant, declaration.important)
        ) {
          overflowX = scalar;
          overflowXImportant = declaration.important;
        } else if (
          property === "overflow-y" &&
          shouldReplaceSlot(overflowY, overflowYImportant, declaration.important)
        ) {
          overflowY = scalar;
          overflowYImportant = declaration.important;
        }
        overflowAxisUsed = true;
      }
    } else if (property === "overscroll-behavior") {
      overscrollBehaviorShorthandUsed = true;
      const items = axisItemsFromValue(declaration.value);
      if (items !== undefined) {
        if (shouldReplaceSlot(overscrollBehaviorX, overscrollBehaviorXImportant, declaration.important)) {
          overscrollBehaviorX = items[0]!;
          overscrollBehaviorXImportant = declaration.important;
        }
        if (shouldReplaceSlot(overscrollBehaviorY, overscrollBehaviorYImportant, declaration.important)) {
          overscrollBehaviorY = items[1]!;
          overscrollBehaviorYImportant = declaration.important;
        }
      }
    } else if (property === "overscroll-behavior-x" || property === "overscroll-behavior-y") {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        if (
          property === "overscroll-behavior-x" &&
          shouldReplaceSlot(overscrollBehaviorX, overscrollBehaviorXImportant, declaration.important)
        ) {
          overscrollBehaviorX = scalar;
          overscrollBehaviorXImportant = declaration.important;
        } else if (
          property === "overscroll-behavior-y" &&
          shouldReplaceSlot(overscrollBehaviorY, overscrollBehaviorYImportant, declaration.important)
        ) {
          overscrollBehaviorY = scalar;
          overscrollBehaviorYImportant = declaration.important;
        }
        overscrollBehaviorAxisUsed = true;
      }
    } else if (property === "flex") {
      const flex = flexComponents(declaration.value);
      if (flex !== undefined) {
        if (
          shouldReplaceSlot(
            flexGrow,
            flexGrowImportant,
            declaration.important,
          )
        ) {
          flexGrow = flex.grow;
          flexGrowImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            flexShrink,
            flexShrinkImportant,
            declaration.important,
          )
        ) {
          flexShrink = flex.shrink;
          flexShrinkImportant = declaration.important;
        }
        if (
          shouldReplaceSlot(
            flexBasis,
            flexBasisImportant,
            declaration.important,
          )
        ) {
          flexBasis = flex.basis;
          flexBasisImportant = declaration.important;
        }
        flexShorthandUsed = true;
      }
    } else if (property === "flex-flow") {
      const flexFlow = flexFlowComponents(declaration.value);
      if (flexFlow !== undefined) {
        if (
          flexFlow.direction !== undefined &&
          shouldReplaceSlot(
            flexDirection,
            flexDirectionImportant,
            declaration.important,
          )
        ) {
          flexDirection = flexFlow.direction;
          flexDirectionImportant = declaration.important;
        }
        if (
          flexFlow.wrap !== undefined &&
          shouldReplaceSlot(
            flexWrap,
            flexWrapImportant,
            declaration.important,
          )
        ) {
          flexWrap = flexFlow.wrap;
          flexWrapImportant = declaration.important;
        }
        flexFlowUsed = true;
      }
    } else if (
      property === "flex-grow" ||
      property === "flex-shrink" ||
      property === "flex-basis"
    ) {
      const scalar = scalarFromValue(declaration.value);
      if (scalar !== undefined) {
        if (
          property === "flex-grow" &&
          shouldReplaceSlot(
            flexGrow,
            flexGrowImportant,
            declaration.important,
          )
        ) {
          flexGrow = scalar;
          flexGrowImportant = declaration.important;
        } else if (
          property === "flex-shrink" &&
          shouldReplaceSlot(
            flexShrink,
            flexShrinkImportant,
            declaration.important,
          )
        ) {
          flexShrink = scalar;
          flexShrinkImportant = declaration.important;
        } else if (
          property === "flex-basis" &&
          shouldReplaceSlot(
            flexBasis,
            flexBasisImportant,
            declaration.important,
          )
        ) {
          flexBasis = scalar;
          flexBasisImportant = declaration.important;
        }
      }
    }
    order += 1;
  }

  const zeroPx: ParsedScalarValue = len(0, "px");
  if (marginSideUsed && marginShorthandUsed) {
    const margin = boxValuesToDeclaration(
      "margin",
      [marginTop, marginRight, marginBottom, marginLeft],
      marginTopImportant ||
        marginRightImportant ||
        marginBottomImportant ||
        marginLeftImportant,
      zeroPx,
    );
    if (margin !== undefined) derived.push(margin);
  }
  if (paddingSideUsed) {
    const padding = boxValuesToDeclaration(
      "padding",
      [paddingTop, paddingRight, paddingBottom, paddingLeft],
      paddingTopImportant ||
        paddingRightImportant ||
        paddingBottomImportant ||
        paddingLeftImportant,
      zeroPx,
    );
    if (padding !== undefined) derived.push(padding);
  }
  if (scrollPaddingShorthandUsed) {
    const fallback: ParsedScalarValue = { kind: "keyword", value: "auto" };
    const values = [scrollPaddingTop, scrollPaddingRight, scrollPaddingBottom, scrollPaddingLeft];
    const names = ["scroll-padding-top", "scroll-padding-right", "scroll-padding-bottom", "scroll-padding-left"];
    const important = scrollPaddingTopImportant ||
      scrollPaddingRightImportant ||
      scrollPaddingBottomImportant ||
      scrollPaddingLeftImportant;
    let i = 0;
    while (i < values.length) {
      const value = values[i] === undefined ? fallback : values[i]!;
      derived.push(createDeclaration(names[i]!, scalarRawValue(value), value, important));
      i += 1;
    }
  }
  if (scrollPaddingSideUsed) {
    const scrollPadding = boxValuesToDeclaration(
      "scroll-padding",
      [scrollPaddingTop, scrollPaddingRight, scrollPaddingBottom, scrollPaddingLeft],
      scrollPaddingTopImportant ||
        scrollPaddingRightImportant ||
        scrollPaddingBottomImportant ||
        scrollPaddingLeftImportant,
      { kind: "keyword", value: "auto" },
    );
    if (scrollPadding !== undefined) derived.push(scrollPadding);
  }
  if (scrollMarginShorthandUsed) {
    const values = [scrollMarginTop, scrollMarginRight, scrollMarginBottom, scrollMarginLeft];
    const names = ["scroll-margin-top", "scroll-margin-right", "scroll-margin-bottom", "scroll-margin-left"];
    const important = scrollMarginTopImportant ||
      scrollMarginRightImportant ||
      scrollMarginBottomImportant ||
      scrollMarginLeftImportant;
    let i = 0;
    while (i < values.length) {
      const value = values[i] === undefined ? zeroPx : values[i]!;
      derived.push(createDeclaration(names[i]!, scalarRawValue(value), value, important));
      i += 1;
    }
  }
  if (scrollMarginSideUsed) {
    const scrollMargin = boxValuesToDeclaration(
      "scroll-margin",
      [scrollMarginTop, scrollMarginRight, scrollMarginBottom, scrollMarginLeft],
      scrollMarginTopImportant ||
        scrollMarginRightImportant ||
        scrollMarginBottomImportant ||
        scrollMarginLeftImportant,
      zeroPx,
    );
    if (scrollMargin !== undefined) derived.push(scrollMargin);
  }
  if (borderSideUsed) {
    const borderWidth = boxValuesToDeclaration(
      "border-width",
      [borderWidthTop, borderWidthRight, borderWidthBottom, borderWidthLeft],
      borderWidthTopImportant ||
        borderWidthRightImportant ||
        borderWidthBottomImportant ||
        borderWidthLeftImportant,
      zeroPx,
    );
    const borderColor = boxScalarToDeclaration(
      "border-color",
      [borderColorTop, borderColorRight, borderColorBottom, borderColorLeft],
      borderColorTopImportant ||
        borderColorRightImportant ||
        borderColorBottomImportant ||
        borderColorLeftImportant,
    );
    const borderStyle = boxValuesToDeclaration(
      "border-style",
      [borderStyleTop, borderStyleRight, borderStyleBottom, borderStyleLeft],
      borderStyleTopImportant ||
        borderStyleRightImportant ||
        borderStyleBottomImportant ||
        borderStyleLeftImportant,
      { kind: "keyword", value: "none" },
    );
    const borderRadius = borderRadiusValuesToDeclaration(
      "border-radius",
      [
        borderRadiusTopLeft,
        borderRadiusTopRight,
        borderRadiusBottomRight,
        borderRadiusBottomLeft,
      ],
      borderRadiusTopLeftImportant ||
        borderRadiusTopRightImportant ||
        borderRadiusBottomRightImportant ||
        borderRadiusBottomLeftImportant,
      zeroPx,
    );
    if (borderWidth !== undefined) derived.push(borderWidth);
    if (borderColor !== undefined) derived.push(borderColor);
    if (borderStyle !== undefined) derived.push(borderStyle);
    if (borderRadius !== undefined) derived.push(borderRadius);
  }
  if (borderImageShorthandUsed) {
    const source =
      borderImageSource === undefined
        ? initialBorderImageSource()
        : borderImageSource;
    const slice =
      borderImageSlice === undefined
        ? initialBorderImageSlice()
        : borderImageSlice;
    const width =
      borderImageWidth === undefined
        ? initialBorderImageWidth()
        : borderImageWidth;
    const outset =
      borderImageOutset === undefined
        ? initialBorderImageOutset()
        : borderImageOutset;
    const repeat =
      borderImageRepeat === undefined
        ? initialBorderImageRepeat()
        : borderImageRepeat;
    derived.push(
      createDeclaration(
        "border-image-source",
        valueRawValue(source),
        source,
        borderImageSourceImportant,
      ),
    );
    derived.push(
      createDeclaration(
        "border-image-slice",
        valueRawValue(slice),
        slice,
        borderImageSliceImportant,
      ),
    );
    derived.push(
      createDeclaration(
        "border-image-width",
        valueRawValue(width),
        width,
        borderImageWidthImportant,
      ),
    );
    derived.push(
      createDeclaration(
        "border-image-outset",
        valueRawValue(outset),
        outset,
        borderImageOutsetImportant,
      ),
    );
    derived.push(
      createDeclaration(
        "border-image-repeat",
        valueRawValue(repeat),
        repeat,
        borderImageRepeatImportant,
      ),
    );
  }
  if (gapAxisUsed && (rowGap !== undefined || columnGap !== undefined)) {
    let row: ParsedScalarValue = { kind: "keyword", value: "normal" };
    if (rowGap !== undefined) row = rowGap;
    let column = row;
    if (columnGap !== undefined) column = columnGap;
    const rawValue =
      scalarRawValue(row) +
      " " +
      scalarRawValue(column);
    const important = rowGapImportant || columnGapImportant;
    derived.push(
      createDeclaration(
        "gap",
        rawValue,
        { kind: "list", items: [row, column] },
        important,
      ),
    );
  }
  if (overflowShorthandUsed) {
    const x = overflowX === undefined ? declarationKeyword("visible") : overflowX;
    const y = overflowY === undefined ? x : overflowY;
    const important = overflowXImportant || overflowYImportant;
    derived.push(createDeclaration("overflow-x", scalarRawValue(x), x, important));
    derived.push(createDeclaration("overflow-y", scalarRawValue(y), y, important));
  }
  if (overflowAxisUsed && (overflowX !== undefined || overflowY !== undefined)) {
    const x = overflowX === undefined ? declarationKeyword("visible") : overflowX;
    const y = overflowY === undefined ? x : overflowY;
    const important = overflowXImportant || overflowYImportant;
    derived.push(
      createDeclaration(
        "overflow",
        scalarRawValue(x) + " " + scalarRawValue(y),
        { kind: "list", items: [x, y] },
        important,
      ),
    );
  }
  if (overscrollBehaviorShorthandUsed) {
    const x = overscrollBehaviorX === undefined ? declarationKeyword("auto") : overscrollBehaviorX;
    const y = overscrollBehaviorY === undefined ? x : overscrollBehaviorY;
    const important = overscrollBehaviorXImportant || overscrollBehaviorYImportant;
    derived.push(createDeclaration("overscroll-behavior-x", scalarRawValue(x), x, important));
    derived.push(createDeclaration("overscroll-behavior-y", scalarRawValue(y), y, important));
  }
  if (
    overscrollBehaviorAxisUsed &&
    (overscrollBehaviorX !== undefined || overscrollBehaviorY !== undefined)
  ) {
    const x = overscrollBehaviorX === undefined ? declarationKeyword("auto") : overscrollBehaviorX;
    const y = overscrollBehaviorY === undefined ? x : overscrollBehaviorY;
    const important = overscrollBehaviorXImportant || overscrollBehaviorYImportant;
    derived.push(
      createDeclaration(
        "overscroll-behavior",
        scalarRawValue(x) + " " + scalarRawValue(y),
        { kind: "list", items: [x, y] },
        important,
      ),
    );
  }
  if (flexShorthandUsed) {
    let grow: ParsedScalarValue = num(0);
    if (flexGrow !== undefined) grow = flexGrow;
    let shrink: ParsedScalarValue = num(1);
    if (flexShrink !== undefined) shrink = flexShrink;
    let basis: ParsedScalarValue = { kind: "keyword", value: "auto" };
    if (flexBasis !== undefined) basis = flexBasis;
    const important =
      flexGrowImportant || flexShrinkImportant || flexBasisImportant;
    derived.push(
      createDeclaration(
        "flex-grow",
        scalarRawValue(grow),
        grow,
        important,
      ),
    );
    derived.push(
      createDeclaration(
        "flex-shrink",
        scalarRawValue(shrink),
        shrink,
        important,
      ),
    );
    derived.push(
      createDeclaration(
        "flex-basis",
        scalarRawValue(basis),
        basis,
        important,
      ),
    );
  }
  if (flexFlowUsed) {
    const important = flexDirectionImportant || flexWrapImportant;
    if (flexDirection !== undefined) {
      derived.push(
        createDeclaration(
          "flex-direction",
          scalarRawValue(flexDirection),
          flexDirection,
          important,
        ),
      );
    }
    if (flexWrap !== undefined) {
      derived.push(
        createDeclaration(
          "flex-wrap",
          scalarRawValue(flexWrap),
          flexWrap,
          important,
        ),
      );
    }
  }
  const textDeclarations = deriveTextCascadeDeclarations(declarations);
  order = 0;
  while (order < textDeclarations.length) {
    derived.push(textDeclarations[order]!);
    order += 1;
  }
  return derived;
}
