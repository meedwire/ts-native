import { isWhitespace } from "./char";
import { trim } from "./string";

export function findTopLevelSeparator(
  source: string,
  separator: number,
): number {
  let depthParen = 0;
  let depthBracket = 0;
  let quote = 0;
  let i = 0;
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
    else if (code === separator && depthParen === 0 && depthBracket === 0)
      return i;
    i += 1;
  }
  return -1;
}

export function splitTopLevel(source: string, separator: number): string[] {
  const out: string[] = [];
  let start = 0;
  let depthParen = 0;
  let depthBracket = 0;
  let quote = 0;
  let i = 0;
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
    else if (code === separator && depthParen === 0 && depthBracket === 0) {
      const part = trim(source.slice(start, i));
      if (part.length > 0) out.push(part);
      start = i + 1;
    }
    i += 1;
  }
  const last = trim(source.slice(start));
  if (last.length > 0) out.push(last);
  return out;
}

export function splitSpaceTopLevel(source: string): string[] {
  const out: string[] = [];
  let start = -1;
  let depthParen = 0;
  let depthBracket = 0;
  let quote = 0;
  let i = 0;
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
      if (start < 0) start = i;
      quote = code;
      i += 1;
      continue;
    }
    if (code === 40) {
      if (start < 0) start = i;
      depthParen += 1;
      i += 1;
      continue;
    }
    if (code === 41) {
      if (depthParen > 0) depthParen -= 1;
      i += 1;
      continue;
    }
    if (code === 91) {
      if (start < 0) start = i;
      depthBracket += 1;
      i += 1;
      continue;
    }
    if (code === 93) {
      if (depthBracket > 0) depthBracket -= 1;
      i += 1;
      continue;
    }
    if (isWhitespace(code) && depthParen === 0 && depthBracket === 0) {
      if (start >= 0) {
        const part = trim(source.slice(start, i));
        if (part.length > 0) out.push(part);
        start = -1;
      }
      i += 1;
      continue;
    }
    if (start < 0) start = i;
    i += 1;
  }
  if (start >= 0) {
    const part = trim(source.slice(start));
    if (part.length > 0) out.push(part);
  }
  return out;
}

export function splitSpaceSlashTopLevel(source: string): string[] {
  const out: string[] = [];
  let start = -1;
  let depthParen = 0;
  let depthBracket = 0;
  let quote = 0;
  let i = 0;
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
      if (start < 0) start = i;
      quote = code;
      i += 1;
      continue;
    }
    if (code === 40) {
      if (start < 0) start = i;
      depthParen += 1;
      i += 1;
      continue;
    }
    if (code === 41) {
      if (depthParen > 0) depthParen -= 1;
      i += 1;
      continue;
    }
    if (code === 91) {
      if (start < 0) start = i;
      depthBracket += 1;
      i += 1;
      continue;
    }
    if (code === 93) {
      if (depthBracket > 0) depthBracket -= 1;
      i += 1;
      continue;
    }
    if (depthParen === 0 && depthBracket === 0) {
      if (isWhitespace(code)) {
        if (start >= 0) {
          const part = trim(source.slice(start, i));
          if (part.length > 0) out.push(part);
          start = -1;
        }
        i += 1;
        continue;
      }
      if (code === 47) {
        if (start >= 0) {
          const part = trim(source.slice(start, i));
          if (part.length > 0) out.push(part);
          start = -1;
        }
        out.push("/");
        i += 1;
        continue;
      }
    }
    if (start < 0) start = i;
    i += 1;
  }
  if (start >= 0) {
    const part = trim(source.slice(start));
    if (part.length > 0) out.push(part);
  }
  return out;
}
