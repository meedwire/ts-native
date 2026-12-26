import type { ParsedColorValue, ParsedKeywordValue, ParsedLengthValue, ParsedNumberValue } from "../types";

export function kw(value: string): ParsedKeywordValue {
  return { kind: "keyword", value };
}

export function len(value: number, unit: string): ParsedLengthValue {
  return { kind: "length", value, unit, numberValue: value, unitText: unit };
}

export function num(value: number): ParsedNumberValue {
  return { kind: "number", value, numberValue: value };
}

export function col(
  r: number,
  g: number,
  b: number,
  a: number,
  text: string,
): ParsedColorValue {
  return { kind: "color", r, g, b, a, text };
}
