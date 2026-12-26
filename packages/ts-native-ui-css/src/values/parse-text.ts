import type { ParsedColorValue, ParsedScalarValue, ParsedValue } from "../types";
import { splitSpaceSlashTopLevel, splitSpaceTopLevel } from "../utils/split";
import { lower, trim } from "../utils/string";
import { col, kw, num } from "./factories";
import { parseColor } from "./parse-color";
import { parseLength } from "./parse-length";
import { parseList, parseListItem } from "./parse-list";
import { parseNumber } from "./parse-number";

export interface FontShorthandComponents {
  family: ParsedValue;
  size: ParsedValue;
  style?: ParsedValue;
  variant?: ParsedValue;
  weight?: ParsedValue;
  stretch?: ParsedValue;
  lineHeight?: ParsedValue;
}

export interface FontVariantComponents {
  ligatures?: ParsedValue;
  caps?: ParsedValue;
  numeric?: ParsedValue;
  eastAsian?: ParsedValue;
  position?: ParsedValue;
  alternates?: ParsedValue;
}

export interface FontSynthesisComponents {
  weight: ParsedScalarValue;
  style: ParsedScalarValue;
  smallCaps: ParsedScalarValue;
  position: ParsedScalarValue;
}

export interface TextDecorationComponents {
  line: ParsedValue;
  style: ParsedScalarValue;
  color: ParsedColorValue;
  thickness: ParsedScalarValue;
}

function scalarList(items: ParsedScalarValue[]): ParsedValue {
  if (items.length === 1) return items[0]!;
  return { kind: "list", items: items };
}

function appendScalar(
  value: ParsedValue | undefined,
  item: ParsedScalarValue,
): ParsedValue {
  if (value === undefined) return item;
  if (value.kind === "list") {
    value.items.push(item);
    return value;
  }
  return { kind: "list", items: [value, item] };
}

function currentColor(): ParsedColorValue {
  return col(0, 0, 0, 1, "currentcolor");
}

function parseKeywordOrString(raw: string): ParsedScalarValue {
  const value = trim(raw);
  if (
    value.length >= 2 &&
    ((value.charCodeAt(0) === 34 &&
      value.charCodeAt(value.length - 1) === 34) ||
      (value.charCodeAt(0) === 39 &&
        value.charCodeAt(value.length - 1) === 39))
  ) {
    let out = "";
    let i = 1;
    while (i < value.length - 1) {
      out += value.charAt(i);
      i += 1;
    }
    return { kind: "string", value: out };
  }
  return kw(lower(value));
}

function parseScalar(raw: string): ParsedScalarValue {
  const colorValue = parseColor(raw);
  if (colorValue !== null) return colorValue;
  const lengthValue = parseLength(raw);
  if (lengthValue !== null) return lengthValue;
  const numeric = parseNumber(raw);
  if (numeric !== null) return num(numeric);
  return parseKeywordOrString(raw);
}

function parseFontFamily(raw: string): ParsedValue {
  const listValue = parseList("font-family", raw);
  if (listValue !== null) return listValue;
  return parseListItem("font-family", raw);
}

function isFontSizeKeyword(value: string): boolean {
  return (
    value === "xx-small" ||
    value === "x-small" ||
    value === "small" ||
    value === "medium" ||
    value === "large" ||
    value === "x-large" ||
    value === "xx-large" ||
    value === "xxx-large" ||
    value === "smaller" ||
    value === "larger" ||
    value === "math"
  );
}

function isFontSizeToken(value: string): boolean {
  if (parseLength(value) !== null) return true;
  return isFontSizeKeyword(lower(value));
}

function isPercentageToken(value: string): boolean {
  const text = trim(value);
  if (text.length === 0) return false;
  return text.charCodeAt(text.length - 1) === 37 && parseLength(text) !== null;
}

function hasFontSizeAfter(tokens: string[], start: number): boolean {
  let i = start;
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (token === "/") return false;
    if (isFontSizeToken(token)) return true;
    i += 1;
  }
  return false;
}

function isAngleToken(value: string): boolean {
  const text = lower(trim(value));
  if (text.length < 4) return false;
  if (
    text.charCodeAt(text.length - 3) === 100 &&
    text.charCodeAt(text.length - 2) === 101 &&
    text.charCodeAt(text.length - 1) === 103
  ) {
    return parseNumber(text.slice(0, text.length - 3)) !== null;
  }
  return false;
}

function isFontWeightToken(value: string): boolean {
  const text = lower(value);
  if (
    text === "bold" ||
    text === "bolder" ||
    text === "lighter"
  ) {
    return true;
  }
  const numeric = parseNumber(text);
  return numeric !== null && numeric >= 1 && numeric <= 1000;
}

function isFontStretchKeyword(value: string): boolean {
  return (
    value === "ultra-condensed" ||
    value === "extra-condensed" ||
    value === "condensed" ||
    value === "semi-condensed" ||
    value === "semi-expanded" ||
    value === "expanded" ||
    value === "extra-expanded" ||
    value === "ultra-expanded"
  );
}

function isSystemFontKeyword(value: string): boolean {
  return (
    value === "caption" ||
    value === "icon" ||
    value === "menu" ||
    value === "message-box" ||
    value === "small-caption" ||
    value === "status-bar"
  );
}

function joinTokens(tokens: string[], start: number): string {
  let out = "";
  let i = start;
  while (i < tokens.length) {
    if (i > start) out += " ";
    out += tokens[i]!;
    i += 1;
  }
  return out;
}

export function parseFontShorthand(
  rawValue: string,
): FontShorthandComponents | undefined {
  const tokens = splitSpaceSlashTopLevel(rawValue);
  if (tokens.length === 0) return undefined;
  if (tokens.length === 1 && isSystemFontKeyword(lower(tokens[0]!)))
    return undefined;
  let style: ParsedValue | undefined = undefined;
  let variant: ParsedValue | undefined = undefined;
  let weight: ParsedValue | undefined = undefined;
  let stretch: ParsedValue | undefined = undefined;
  let size: ParsedValue | undefined = undefined;
  let fontLineHeightValue: ParsedValue | undefined = undefined;
  let familyStart = -1;
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;
    const text = lower(token);
    if (text === "normal") {
      i += 1;
      continue;
    }
    if (isFontSizeToken(token)) {
      size = parseScalar(token);
      if (i + 1 < tokens.length && tokens[i + 1] === "/") {
        if (i + 2 >= tokens.length) return undefined;
        fontLineHeightValue = parseScalar(tokens[i + 2]!);
        familyStart = i + 3;
      } else {
        familyStart = i + 1;
      }
      break;
    }
    if (
      text === "italic" ||
      text === "oblique"
    ) {
      if (
        text === "oblique" &&
        i + 1 < tokens.length &&
        isAngleToken(tokens[i + 1]!)
      ) {
        style = {
          kind: "list",
          items: [kw("oblique"), kw(lower(tokens[i + 1]!))],
        };
        i += 2;
      } else {
        style = kw(text);
        i += 1;
      }
      continue;
    }
    if (text === "small-caps") {
      variant = kw("small-caps");
      i += 1;
      continue;
    }
    if (isFontWeightToken(text)) {
      weight = parseScalar(text);
      i += 1;
      continue;
    }
    if (
      isFontStretchKeyword(text) ||
      (isPercentageToken(token) && hasFontSizeAfter(tokens, i + 1))
    ) {
      stretch = parseScalar(token);
      i += 1;
      continue;
    }
    return undefined;
  }
  if (size === undefined || familyStart < 0 || familyStart >= tokens.length)
    return undefined;
  const familyRaw = joinTokens(tokens, familyStart);
  if (trim(familyRaw).length === 0) return undefined;
  return {
    family: parseFontFamily(familyRaw),
    size: size,
    style: style,
    variant: variant,
    weight: weight,
    stretch: stretch,
    lineHeight: fontLineHeightValue,
  };
}

function isLigatureKeyword(value: string): boolean {
  return (
    value === "none" ||
    value === "common-ligatures" ||
    value === "no-common-ligatures" ||
    value === "discretionary-ligatures" ||
    value === "no-discretionary-ligatures" ||
    value === "historical-ligatures" ||
    value === "no-historical-ligatures" ||
    value === "contextual" ||
    value === "no-contextual"
  );
}

function isCapsKeyword(value: string): boolean {
  return (
    value === "small-caps" ||
    value === "all-small-caps" ||
    value === "petite-caps" ||
    value === "all-petite-caps" ||
    value === "unicase" ||
    value === "titling-caps"
  );
}

function isNumericKeyword(value: string): boolean {
  return (
    value === "lining-nums" ||
    value === "oldstyle-nums" ||
    value === "proportional-nums" ||
    value === "tabular-nums" ||
    value === "diagonal-fractions" ||
    value === "stacked-fractions" ||
    value === "ordinal" ||
    value === "slashed-zero"
  );
}

function isEastAsianKeyword(value: string): boolean {
  return (
    value === "jis78" ||
    value === "jis83" ||
    value === "jis90" ||
    value === "jis04" ||
    value === "simplified" ||
    value === "traditional" ||
    value === "full-width" ||
    value === "proportional-width" ||
    value === "ruby"
  );
}

function isAlternatesKeyword(value: string): boolean {
  return (
    value === "historical-forms" ||
    value.indexOf("stylistic(") === 0 ||
    value.indexOf("styleset(") === 0 ||
    value.indexOf("character-variant(") === 0 ||
    value.indexOf("swash(") === 0 ||
    value.indexOf("ornaments(") === 0 ||
    value.indexOf("annotation(") === 0
  );
}

export function parseFontVariantShorthand(
  rawValue: string,
): FontVariantComponents | undefined {
  const tokens = splitSpaceTopLevel(rawValue);
  if (tokens.length === 0) return undefined;
  const components: FontVariantComponents = {};
  let i = 0;
  while (i < tokens.length) {
    const text = lower(tokens[i]!);
    const item = kw(text);
    if (text === "normal") {
      i += 1;
      continue;
    }
    if (isLigatureKeyword(text)) {
      components.ligatures = appendScalar(components.ligatures, item);
    } else if (isCapsKeyword(text)) {
      components.caps = appendScalar(components.caps, item);
    } else if (isNumericKeyword(text)) {
      components.numeric = appendScalar(components.numeric, item);
    } else if (isEastAsianKeyword(text)) {
      components.eastAsian = appendScalar(components.eastAsian, item);
    } else if (text === "sub" || text === "super") {
      components.position = item;
    } else if (isAlternatesKeyword(text)) {
      components.alternates = appendScalar(components.alternates, item);
    } else {
      return undefined;
    }
    i += 1;
  }
  return components;
}

function appendValueItems(
  items: ParsedScalarValue[],
  value: ParsedValue | undefined,
): void {
  if (value === undefined) return;
  if (value.kind === "list") {
    let i = 0;
    while (i < value.items.length) {
      items.push(value.items[i]!);
      i += 1;
    }
  } else if (!(value.kind === "keyword" && value.value === "normal")) {
    items.push(value);
  }
}

export function fontVariantShorthandFromLonghands(
  ligatures: ParsedValue | undefined,
  caps: ParsedValue | undefined,
  numeric: ParsedValue | undefined,
  eastAsian: ParsedValue | undefined,
  position: ParsedValue | undefined,
  alternates: ParsedValue | undefined,
): ParsedValue {
  const items: ParsedScalarValue[] = [];
  appendValueItems(items, ligatures);
  appendValueItems(items, caps);
  appendValueItems(items, numeric);
  appendValueItems(items, eastAsian);
  appendValueItems(items, position);
  appendValueItems(items, alternates);
  if (items.length === 0) return kw("normal");
  return scalarList(items);
}

export function parseFontSynthesisShorthand(
  rawValue: string,
): FontSynthesisComponents | undefined {
  const tokens = splitSpaceTopLevel(rawValue);
  if (tokens.length === 0) return undefined;
  const auto = kw("auto");
  const none = kw("none");
  const components: FontSynthesisComponents = {
    weight: none,
    style: none,
    smallCaps: none,
    position: none,
  };
  if (tokens.length === 1 && lower(tokens[0]!) === "none")
    return components;
  let found = false;
  let i = 0;
  while (i < tokens.length) {
    const text = lower(tokens[i]!);
    if (text === "weight") {
      components.weight = auto;
      found = true;
    } else if (text === "style") {
      components.style = auto;
      found = true;
    } else if (text === "small-caps") {
      components.smallCaps = auto;
      found = true;
    } else if (text === "position") {
      components.position = auto;
      found = true;
    } else {
      return undefined;
    }
    i += 1;
  }
  return found ? components : undefined;
}

export function fontSynthesisShorthandFromLonghands(
  weight: ParsedScalarValue,
  style: ParsedScalarValue,
  smallCaps: ParsedScalarValue,
  position: ParsedScalarValue,
): ParsedValue {
  const items: ParsedScalarValue[] = [];
  if (weight.kind === "keyword" && weight.value === "auto")
    items.push(kw("weight"));
  if (style.kind === "keyword" && style.value === "auto")
    items.push(kw("style"));
  if (smallCaps.kind === "keyword" && smallCaps.value === "auto")
    items.push(kw("small-caps"));
  if (position.kind === "keyword" && position.value === "auto")
    items.push(kw("position"));
  if (items.length === 0) return kw("none");
  return scalarList(items);
}

function isTextDecorationLineKeyword(value: string): boolean {
  return (
    value === "none" ||
    value === "underline" ||
    value === "overline" ||
    value === "line-through" ||
    value === "blink" ||
    value === "spelling-error" ||
    value === "grammar-error"
  );
}

function isTextDecorationStyleKeyword(value: string): boolean {
  return (
    value === "solid" ||
    value === "double" ||
    value === "dotted" ||
    value === "dashed" ||
    value === "wavy"
  );
}

function isTextDecorationThicknessKeyword(value: string): boolean {
  return value === "auto" || value === "from-font";
}

export function parseTextDecorationShorthand(
  rawValue: string,
): TextDecorationComponents | undefined {
  const tokens = splitSpaceTopLevel(rawValue);
  if (tokens.length === 0) return undefined;
  const lineItems: ParsedScalarValue[] = [];
  let style: ParsedScalarValue = kw("solid");
  let color: ParsedColorValue = currentColor();
  let thickness: ParsedScalarValue = kw("auto");
  let found = false;
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;
    const text = lower(token);
    const colorValue = parseColor(token);
    const lengthValue = parseLength(token);
    if (isTextDecorationLineKeyword(text)) {
      lineItems.push(kw(text));
      found = true;
    } else if (isTextDecorationStyleKeyword(text)) {
      style = kw(text);
      found = true;
    } else if (colorValue !== null) {
      color = colorValue;
      found = true;
    } else if (
      lengthValue !== null ||
      isTextDecorationThicknessKeyword(text)
    ) {
      thickness = lengthValue === null ? kw(text) : lengthValue;
      found = true;
    } else {
      return undefined;
    }
    i += 1;
  }
  if (!found) return undefined;
  const line = lineItems.length === 0 ? kw("none") : scalarList(lineItems);
  return {
    line: line,
    style: style,
    color: color,
    thickness: thickness,
  };
}

export function whiteSpaceShorthandFromLonghands(
  collapse: ParsedScalarValue,
  wrapMode: ParsedScalarValue,
  wrapStyle: ParsedScalarValue,
): ParsedValue {
  if (
    collapse.kind === "keyword" &&
    wrapMode.kind === "keyword" &&
    wrapStyle.kind === "keyword" &&
    wrapStyle.value === "auto"
  ) {
    if (collapse.value === "collapse" && wrapMode.value === "wrap")
      return kw("normal");
    if (collapse.value === "preserve" && wrapMode.value === "nowrap")
      return kw("pre");
    if (collapse.value === "preserve" && wrapMode.value === "wrap")
      return kw("pre-wrap");
    if (collapse.value === "preserve-breaks" && wrapMode.value === "wrap")
      return kw("pre-line");
    if (collapse.value === "collapse" && wrapMode.value === "nowrap")
      return kw("nowrap");
    if (collapse.value === "break-spaces" && wrapMode.value === "wrap")
      return kw("break-spaces");
  }
  if (
    wrapStyle.kind === "keyword" &&
    wrapStyle.value === "auto"
  ) {
    return { kind: "list", items: [collapse, wrapMode] };
  }
  return { kind: "list", items: [collapse, wrapMode, wrapStyle] };
}
