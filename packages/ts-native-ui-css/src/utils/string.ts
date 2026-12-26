import { isWhitespace } from "./char";

export const CSS_LOWER = "abcdefghijklmnopqrstuvwxyz";

export function trim(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isWhitespace(value.charCodeAt(start))) start += 1;
  while (end > start && isWhitespace(value.charCodeAt(end - 1))) end -= 1;
  let out = "";
  let i = start;
  while (i < end) {
    out += value.charAt(i);
    i += 1;
  }
  return out;
}

export function lowerChar(code: number, fallback: string): string {
  if (code >= 65 && code <= 90) return CSS_LOWER.charAt(code - 65);
  return fallback;
}

export function lower(value: string): string {
  let out = "";
  let i = 0;
  while (i < value.length) {
    const code = value.charCodeAt(i);
    if (code >= 65 && code <= 90) out += CSS_LOWER.charAt(code - 65);
    else out += value.charAt(i);
    i += 1;
  }
  return out;
}

export function eqIgnoreCase(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length) {
    if (
      lowerChar(a.charCodeAt(i), a.charAt(i)) !==
      lowerChar(b.charCodeAt(i), b.charAt(i))
    ) {
      return false;
    }
    i += 1;
  }
  return true;
}

export function startsWithIgnoreCase(
  source: string,
  start: number,
  token: string,
): boolean {
  if (start + token.length > source.length) return false;
  let i = 0;
  while (i < token.length) {
    if (
      lowerChar(source.charCodeAt(start + i), source.charAt(start + i)) !==
      lowerChar(token.charCodeAt(i), token.charAt(i))
    ) {
      return false;
    }
    i += 1;
  }
  return true;
}
