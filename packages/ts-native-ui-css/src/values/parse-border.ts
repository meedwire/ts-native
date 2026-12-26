import type { ParsedScalarValue, ParsedValue } from "../types";
import { splitSpaceSlashTopLevel, splitSpaceTopLevel } from "../utils/split";
import { lower, startsWithIgnoreCase, trim } from "../utils/string";
import { kw, len, num } from "./factories";
import { parseColor } from "./parse-color";
import { parseLength } from "./parse-length";
import { parseNumber } from "./parse-number";

export interface BorderComponents {
  width: ParsedScalarValue | undefined;
  style: ParsedScalarValue | undefined;
  color: ParsedScalarValue | undefined;
}

export interface BorderRadiusCorner {
  horizontal: ParsedScalarValue;
  vertical: ParsedScalarValue;
}

export interface BorderImageComponents {
  source: ParsedValue | undefined;
  slice: ParsedValue | undefined;
  width: ParsedValue | undefined;
  outset: ParsedValue | undefined;
  repeat: ParsedValue | undefined;
}

export function isBorderSideShorthandName(property: string): boolean {
  return (
    property === "border" ||
    property === "border-top" ||
    property === "border-right" ||
    property === "border-bottom" ||
    property === "border-left"
  );
}

export function isBorderStyleKeywordText(value: string): boolean {
  const text = lower(trim(value));
  return (
    text === "none" ||
    text === "hidden" ||
    text === "dotted" ||
    text === "dashed" ||
    text === "solid" ||
    text === "double" ||
    text === "groove" ||
    text === "ridge" ||
    text === "inset" ||
    text === "outset"
  );
}

export function isBorderImageRepeatKeywordText(value: string): boolean {
  const text = lower(trim(value));
  return (
    text === "stretch" ||
    text === "repeat" ||
    text === "round" ||
    text === "space"
  );
}

export function isBorderWidthKeywordText(value: string): boolean {
  const text = lower(trim(value));
  return text === "thin" || text === "medium" || text === "thick";
}

export function parseBorderWidthToken(
  rawValue: string,
): ParsedScalarValue | undefined {
  const length = parseLength(rawValue);
  if (length !== null) return length;
  if (isBorderWidthKeywordText(rawValue)) return kw(lower(trim(rawValue)));
  return undefined;
}

export function parseBorderStyleToken(
  rawValue: string,
): ParsedScalarValue | undefined {
  if (isBorderStyleKeywordText(rawValue)) return kw(lower(trim(rawValue)));
  return undefined;
}

export function parseBorderWidthValue(
  rawValue: string,
): ParsedScalarValue | undefined {
  const parts = splitSpaceTopLevel(rawValue);
  let i = 0;
  while (i < parts.length) {
    const width = parseBorderWidthToken(parts[i]!);
    if (width !== undefined) return width;
    i += 1;
  }
  return undefined;
}

export function parseBorderStyleValue(
  rawValue: string,
): ParsedScalarValue | undefined {
  const parts = splitSpaceTopLevel(rawValue);
  let i = 0;
  while (i < parts.length) {
    const style = parseBorderStyleToken(parts[i]!);
    if (style !== undefined) return style;
    i += 1;
  }
  return undefined;
}

export function parseBorderColorValue(
  rawValue: string,
): ParsedScalarValue | undefined {
  const parts = splitSpaceTopLevel(rawValue);
  let i = 0;
  while (i < parts.length) {
    const color = parseColor(parts[i]!);
    if (color !== null) return color;
    i += 1;
  }
  return undefined;
}

export function parseBorderComponents(rawValue: string): BorderComponents {
  return {
    width: parseBorderWidthValue(rawValue),
    style: parseBorderStyleValue(rawValue),
    color: parseBorderColorValue(rawValue),
  };
}

export function parseImageSourceValue(
  rawValue: string,
): ParsedScalarValue | undefined {
  const value = trim(rawValue);
  if (value.length === 0) return undefined;
  const text = lower(value);
  if (text === "none") return kw("none");
  if (startsWithIgnoreCase(value, 0, "url(")) {
    const open = value.indexOf("(");
    const close = value.lastIndexOf(")");
    if (open >= 0 && close > open) {
      let url = trim(value.slice(open + 1, close));
      if (
        url.length >= 2 &&
        ((url.charCodeAt(0) === 34 &&
          url.charCodeAt(url.length - 1) === 34) ||
          (url.charCodeAt(0) === 39 &&
            url.charCodeAt(url.length - 1) === 39))
      ) {
        url = url.slice(1, url.length - 1);
      }
      return { kind: "string", value: url };
    }
  }
  if (value.indexOf("(") > 0 && value.charCodeAt(value.length - 1) === 41) {
    return { kind: "string", value };
  }
  return undefined;
}

export function parseBorderListItem(
  property: string,
  itemText: string,
): ParsedScalarValue {
  const value = trim(itemText);
  if (value === "/") return kw("/");
  if (isBorderSideShorthandName(property)) {
    const width = parseBorderWidthToken(value);
    if (width !== undefined) return width;
    const style = parseBorderStyleToken(value);
    if (style !== undefined) return style;
    const color = parseColor(value);
    if (color !== null) return color;
  }
  if (property === "border-image" || property === "border-image-source") {
    const source = parseImageSourceValue(value);
    if (source !== undefined) return source;
  }
  const length = parseLength(value);
  if (length !== null) return length;
  const numeric = parseNumber(value);
  if (numeric !== null) return num(numeric);
  return kw(lower(value));
}

function boxItemsFromScalars(
  items: ParsedScalarValue[],
): ParsedScalarValue[] | undefined {
  if (items.length === 0) return undefined;
  const first = items[0]!;
  if (items.length === 1) return [first, first, first, first];
  const second = items[1]!;
  if (items.length === 2) return [first, second, first, second];
  const third = items[2]!;
  if (items.length === 3) return [first, second, third, second];
  return [first, second, third, items[3]!];
}

function copyScalarRange(
  items: ParsedScalarValue[],
  start: number,
  end: number,
): ParsedScalarValue[] {
  const out: ParsedScalarValue[] = [];
  let i = start;
  while (i < end && i < items.length) {
    out.push(items[i]!);
    i += 1;
  }
  return out;
}

function borderRadiusSlashIndex(items: ParsedScalarValue[]): number {
  let i = 0;
  while (i < items.length) {
    const item = items[i]!;
    if (item.kind === "keyword" && item.value === "/") return i;
    i += 1;
  }
  return -1;
}

export function borderRadiusCornersFromValue(
  value: ParsedValue,
): BorderRadiusCorner[] | undefined {
  const items = value.kind === "list" ? value.items : [value];
  const slash = borderRadiusSlashIndex(items);
  let horizontalSource: ParsedScalarValue[] = items;
  let verticalSource: ParsedScalarValue[] = items;
  if (slash >= 0) {
    horizontalSource = copyScalarRange(items, 0, slash);
    verticalSource = copyScalarRange(items, slash + 1, items.length);
    if (verticalSource.length === 0) verticalSource = horizontalSource;
  }
  const horizontal = boxItemsFromScalars(horizontalSource);
  const vertical = boxItemsFromScalars(verticalSource);
  if (horizontal === undefined || vertical === undefined) return undefined;
  return [
    { horizontal: horizontal[0]!, vertical: vertical[0]! },
    { horizontal: horizontal[1]!, vertical: vertical[1]! },
    { horizontal: horizontal[2]!, vertical: vertical[2]! },
    { horizontal: horizontal[3]!, vertical: vertical[3]! },
  ];
}

export function borderRadiusCornerFromValue(
  value: ParsedValue,
): BorderRadiusCorner | undefined {
  const items = value.kind === "list" ? value.items : [value];
  if (items.length === 0) return undefined;
  const horizontal = items[0]!;
  let vertical = horizontal;
  let i = 1;
  while (i < items.length) {
    const item = items[i]!;
    if (!(item.kind === "keyword" && item.value === "/")) {
      vertical = item;
      break;
    }
    i += 1;
  }
  return { horizontal, vertical };
}

function borderImageScalarItem(rawValue: string): ParsedScalarValue {
  const source = parseImageSourceValue(rawValue);
  if (source !== undefined) return source;
  const length = parseLength(rawValue);
  if (length !== null) return length;
  const numeric = parseNumber(rawValue);
  if (numeric !== null) return num(numeric);
  return kw(lower(trim(rawValue)));
}

function valueFromItems(
  items: ParsedScalarValue[],
): ParsedValue | undefined {
  if (items.length === 0) return undefined;
  if (items.length === 1) return items[0]!;
  return { kind: "list", items };
}

export function initialBorderImageSource(): ParsedValue {
  return kw("none");
}

export function initialBorderImageSlice(): ParsedValue {
  return len(100, "%");
}

export function initialBorderImageWidth(): ParsedValue {
  return num(1);
}

export function initialBorderImageOutset(): ParsedValue {
  return num(0);
}

export function initialBorderImageRepeat(): ParsedValue {
  return kw("stretch");
}

export function parseBorderImageComponents(
  rawValue: string,
): BorderImageComponents {
  const tokens = splitSpaceSlashTopLevel(rawValue);
  let section = 0;
  let source: ParsedValue | undefined = undefined;
  const sliceItems: ParsedScalarValue[] = [];
  const widthItems: ParsedScalarValue[] = [];
  const outsetItems: ParsedScalarValue[] = [];
  const repeatItems: ParsedScalarValue[] = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (token === "/") {
      section += 1;
      i += 1;
      continue;
    }
    if (isBorderImageRepeatKeywordText(token)) {
      if (repeatItems.length < 2) repeatItems.push(kw(lower(trim(token))));
      i += 1;
      continue;
    }
    if (section === 0) {
      const imageSource = parseImageSourceValue(token);
      if (source === undefined && imageSource !== undefined) {
        source = imageSource;
      } else {
        sliceItems.push(borderImageScalarItem(token));
      }
    } else if (section === 1) {
      widthItems.push(borderImageScalarItem(token));
    } else {
      outsetItems.push(borderImageScalarItem(token));
    }
    i += 1;
  }
  return {
    source,
    slice: valueFromItems(sliceItems),
    width: valueFromItems(widthItems),
    outset: valueFromItems(outsetItems),
    repeat: valueFromItems(repeatItems),
  };
}
