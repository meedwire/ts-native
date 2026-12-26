import type { ParsedScalarValue, ParsedValue } from "../types";
import { lower, trim } from "../utils/string";
import { splitSpaceTopLevel } from "../utils/split";
import { num } from "./factories";
import { parseLength } from "./parse-length";
import { parseListItem } from "./parse-list";
import { parseNumber } from "./parse-number";

// Flexbox §7.1: zero sem unidade antes de dois fatores conta como número.
function parseFlexFactorOrBasis(token: string): ParsedScalarValue {
  return token === "0" ? num(0) : parseListItem("flex", token);
}

export function parseFlexValue(rawValue: string): ParsedValue {
  const normalized = lower(trim(rawValue));
  if (
    normalized === "none" ||
    normalized === "auto" ||
    normalized === "initial" ||
    normalized === "unset" ||
    normalized === "inherit" ||
    normalized === "revert" ||
    normalized === "revert-layer"
  ) {
    return { kind: "keyword", value: normalized };
  }
  const singleNumber = parseNumber(normalized);
  if (singleNumber !== null)
    return { kind: "list", items: [num(singleNumber)] };
  const singleLength = parseLength(normalized);
  if (singleLength !== null) return { kind: "list", items: [singleLength] };
  const itemsText = splitSpaceTopLevel(rawValue);
  const firstText = itemsText[0];
  if (firstText === undefined) return { kind: "keyword", value: "" };
  const first = parseFlexFactorOrBasis(firstText);
  const secondText = itemsText[1];
  if (secondText === undefined) return { kind: "list", items: [first] };
  const second = parseFlexFactorOrBasis(secondText);
  const thirdText = itemsText[2];
  if (thirdText === undefined) return { kind: "list", items: [first, second] };
  const third = parseListItem("flex", thirdText);
  return { kind: "list", items: [first, second, third] };
}
