import "native:string";
import { isWhitespace } from "./char";

export const CSS_LOWER = "abcdefghijklmnopqrstuvwxyz";

export function trim(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isWhitespace(value.charCodeAt(start))) start += 1;
  while (end > start && isWhitespace(value.charCodeAt(end - 1))) end -= 1;
  return start === 0 && end === value.length ? value : value.slice(start, end);
}

export function lowerChar(code: number, fallback: string): string {
  if (code >= 65 && code <= 90) return CSS_LOWER.charAt(code - 65);
  return fallback;
}

export function lower(value: string): string { return lowered(value, ""); }

// VALUE com cada letra maiuscula em minuscula, com MARK antes dela quando nao e a primeira. O que ja e minusculo volta como veio.
export function lowered(value: string, mark: string): string {
  let out = "", from = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 65 || code > 90) continue;
    out += value.slice(from, i) + (i > 0 ? mark : "") + CSS_LOWER.charAt(code - 65);
    from = i + 1;
  }
  return from === 0 ? value : out + value.slice(from);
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

// WORDS has a space before and after each word.
export function listed(words: string, word: string): boolean { return words.includes(" " + word + " "); }

// The words any property takes, that say where the value comes from.
export function isGeneralWord(text: string): boolean {
  const word = lower(trim(text));
  return word === "inherit" || word === "unset" || word === "initial" || word === "revert" || word === "revert-layer";
}
