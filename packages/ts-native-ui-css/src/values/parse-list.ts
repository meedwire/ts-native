import type { ParsedListValue, ParsedScalarValue } from "../types";
import { lower, trim } from "../utils/string";
import { splitSpaceSlashTopLevel, splitSpaceTopLevel, splitTopLevel } from "../utils/split";
import { isBorderSideShorthandName, parseBorderListItem } from "./parse-border";
import { len, num } from "./factories";
import { parseColor } from "./parse-color";
import { parseLength } from "./parse-length";
import { parseNumber } from "./parse-number";
import { isColorProperty } from "./properties";

export function parseListItem(
  property: string,
  itemText: string,
): ParsedScalarValue {
  if (property === "font-family") {
    const trimmed = trim(itemText);
    if (
      trimmed.length >= 2 &&
      ((trimmed.charCodeAt(0) === 34 &&
        trimmed.charCodeAt(trimmed.length - 1) === 34) ||
        (trimmed.charCodeAt(0) === 39 &&
          trimmed.charCodeAt(trimmed.length - 1) === 39))
    ) {
      let text = "";
      let i = 1;
      while (i < trimmed.length - 1) {
        text += trimmed.charAt(i);
        i += 1;
      }
      return { kind: "string", value: text };
    }
    return { kind: "keyword", value: trimmed };
  }
  if (
    property === "border-image" ||
    property === "border-image-source" ||
    isBorderSideShorthandName(property)
  ) {
    return parseBorderListItem(property, itemText);
  }
  if (
    isColorProperty(property) ||
    property === "scrollbar-color" ||
    property === "text-decoration" ||
    property === "text-shadow"
  ) {
    const colorValue = parseColor(itemText);
    if (colorValue !== null) {
      return {
        kind: "color",
        r: colorValue.r,
        g: colorValue.g,
        b: colorValue.b,
        a: colorValue.a,
        text: colorValue.text,
      };
    }
  }
  const lengthValue = parseLength(itemText);
  if (lengthValue !== null) {
    return len(lengthValue.value, lengthValue.unit);
  }
  const numericValue = parseNumber(itemText);
  if (numericValue !== null) {
    return num(numericValue);
  }
  return { kind: "keyword", value: lower(itemText) };
}

export function parseList(
  property: string,
  rawValue: string,
): ParsedListValue | null {
  if (property === "font-family") {
    const familyItems = splitTopLevel(rawValue, 44);
    if (familyItems.length === 0) return null;
    const first = parseListItem(property, familyItems[0]!);
    if (familyItems.length === 1) return { kind: "list", items: [first] };
    const second = parseListItem(property, familyItems[1]!);
    if (familyItems.length === 2)
      return { kind: "list", items: [first, second] };
    const third = parseListItem(property, familyItems[2]!);
    if (familyItems.length === 3)
      return { kind: "list", items: [first, second, third] };
    const fourth = parseListItem(property, familyItems[3]!);
    return { kind: "list", items: [first, second, third, fourth] };
  }
  if (
    property === "font-feature-settings" ||
    property === "font-variation-settings" ||
    property === "text-shadow"
  ) {
    const commaItems = splitTopLevel(rawValue, 44);
    if (commaItems.length > 1) {
      const items: ParsedScalarValue[] = [];
      let itemIndex = 0;
      while (itemIndex < commaItems.length) {
        items.push(parseListItem(property, commaItems[itemIndex]!));
        itemIndex += 1;
      }
      return { kind: "list", items };
    }
  }
  if (
    property === "border-radius" ||
    property === "border-image" ||
    property === "border-image-slice"
  ) {
    const allItemsText =
      property === "border-radius" || property === "border-image"
        ? splitSpaceSlashTopLevel(rawValue)
        : splitSpaceTopLevel(rawValue);
    if (allItemsText.length <= 1) return null;
    const items: ParsedScalarValue[] = [];
    let itemIndex = 0;
    while (itemIndex < allItemsText.length) {
      items.push(parseListItem(property, allItemsText[itemIndex]!));
      itemIndex += 1;
    }
    return { kind: "list", items };
  }
  const itemsText = splitSpaceTopLevel(rawValue);
  if (itemsText.length <= 1) return null;
  const first = parseListItem(property, itemsText[0]!);
  const second = parseListItem(property, itemsText[1]!);
  if (itemsText.length === 2) {
    return { kind: "list", items: [first, second] };
  }
  const third = parseListItem(property, itemsText[2]!);
  if (itemsText.length === 3) {
    return { kind: "list", items: [first, second, third] };
  }
  const fourth = parseListItem(property, itemsText[3]!);
  if (itemsText.length === 4) {
    return { kind: "list", items: [first, second, third, fourth] };
  }
  return { kind: "list", items: [first, second, third, fourth] };
}
