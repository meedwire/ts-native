import { isWhitespace } from "../utils/char";

export function copyRange(source: string, start: number, end: number): string {
  return source.slice(start < 0 ? 0 : start, end > source.length ? source.length : end);
}

// CSS Syntax 3 §4.3.2: a comment gives no token, wherever it is. One inside a string is part of the string.
export function withoutComments(source: string): string {
  if (source.indexOf("/*") < 0) return source;
  let out = "", from = 0, quote = 0, i = 0;
  while (i < source.length) {
    const code = source.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) i += 1;
      else if (code === quote) quote = 0;
    } else if (code === 34 || code === 39) quote = code;
    else if (code === 47 && source.charCodeAt(i + 1) === 42) {
      out += source.slice(from, i);
      const end = source.indexOf("*/", i + 2);
      if (end < 0) return out;
      from = end + 2;
      i = end + 1;
    }
    i += 1;
  }
  return out + source.slice(from);
}

export function skipSpace(source: string, start: number): number {
  let i = start;
  while (i < source.length && isWhitespace(source.charCodeAt(i))) i += 1;
  return i;
}

export function findBlockStart(source: string, start: number): number {
  let depthParen = 0;
  let depthBracket = 0;
  let quote = 0;
  let i = start;
  while (i < source.length) {
    const code = source.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) i += 2;
      else {
        if (code === quote) quote = 0;
        i += 1;
      }
      continue;
    }
    if (code === 34 || code === 39) {
      quote = code;
      i += 1;
      continue;
    }
    if (code === 40) depthParen += 1;
    else if (code === 41 && depthParen > 0) depthParen -= 1;
    else if (code === 91) depthBracket += 1;
    else if (code === 93 && depthBracket > 0) depthBracket -= 1;
    else if (code === 123 && depthParen === 0 && depthBracket === 0) return i;
    i += 1;
  }
  return -1;
}

// CSS Syntax 3 §5.4.8: the end of the sheet closes what is still open.
export function findBlockEnd(source: string, blockStart: number): number {
  let depthBrace = 1;
  let depthParen = 0;
  let depthBracket = 0;
  let quote = 0;
  let i = blockStart + 1;
  while (i < source.length) {
    const code = source.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) i += 2;
      else {
        if (code === quote) quote = 0;
        i += 1;
      }
      continue;
    }
    if (code === 34 || code === 39) {
      quote = code;
      i += 1;
      continue;
    }
    if (code === 40) depthParen += 1;
    else if (code === 41 && depthParen > 0) depthParen -= 1;
    else if (code === 91) depthBracket += 1;
    else if (code === 93 && depthBracket > 0) depthBracket -= 1;
    else if (code === 123 && depthParen === 0 && depthBracket === 0)
      depthBrace += 1;
    else if (code === 125 && depthParen === 0 && depthBracket === 0) {
      depthBrace -= 1;
      if (depthBrace === 0) return i;
    }
    i += 1;
  }
  return source.length;
}
