// WGSL lexer. Written in the subset ntsc compiles: plain functions, numeric
// token kinds, no regular expressions, no classes.
import { syntaxError } from "./diagnostic.ts";

export const T_EOF = 0;
export const T_IDENT = 1;
export const T_INT = 2;
export const T_FLOAT = 3;
export const T_PUNCT = 4;

export interface Token {
  kind: number;
  text: string;
  line: number;
  col: number;
  // Numeric tokens only.
  value: number;
  suffix: string;
}

const PUNCT3 = ["<<=", ">>="];
const PUNCT2 = ["&&", "||", "==", "!=", "<=", ">=", "<<", ">>", "->", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^="];
const PUNCT1 = "(){}[],;:.@=+-*/%&|^~!<>";

function wgslIsDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function wgslIsHexDigit(c: number): boolean {
  return (c >= 48 && c <= 57) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70);
}

function wgslIsIdentStart(c: number): boolean {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
}

function wgslIsIdentContinue(c: number): boolean {
  return wgslIsIdentStart(c) || wgslIsDigit(c);
}

function wgslIsLineBreak(c: number): boolean {
  return c === 10 || c === 11 || c === 12 || c === 13 || c === 0x85 || c === 0x2028 || c === 0x2029;
}

function wgslIsBlank(c: number): boolean {
  return c === 32 || c === 9 || c === 0x200e || c === 0x200f;
}

export function wgslTokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const n = source.length;
  let i = 0;
  let line = 1;
  let lineStart = 0;

  function col(offset: number): number {
    return offset - lineStart + 1;
  }

  function newline(c: number): void {
    if (c === 13 && i + 1 < n && source.charCodeAt(i + 1) === 10) i++;
    i++;
    line++;
    lineStart = i;
  }

  function push(kind: number, text: string, startLine: number, startCol: number, value: number, suffix: string): void {
    tokens.push({ kind, text, line: startLine, col: startCol, value, suffix });
  }

  while (i < n) {
    const c = source.charCodeAt(i);
    if (wgslIsLineBreak(c)) {
      newline(c);
      continue;
    }
    if (wgslIsBlank(c)) {
      i++;
      continue;
    }
    // line comment
    if (c === 47 && i + 1 < n && source.charCodeAt(i + 1) === 47) {
      i += 2;
      while (i < n && !wgslIsLineBreak(source.charCodeAt(i))) i++;
      continue;
    }
    // block comment (nests)
    if (c === 47 && i + 1 < n && source.charCodeAt(i + 1) === 42) {
      const startLine = line;
      const startCol = col(i);
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        const d = source.charCodeAt(i);
        if (d === 47 && i + 1 < n && source.charCodeAt(i + 1) === 42) {
          depth++;
          i += 2;
        } else if (d === 42 && i + 1 < n && source.charCodeAt(i + 1) === 47) {
          depth--;
          i += 2;
        } else if (wgslIsLineBreak(d)) {
          newline(d);
        } else {
          i++;
        }
      }
      if (depth > 0) throw syntaxError({ line: startLine, col: startCol }, "unterminated block comment");
      continue;
    }
    if (wgslIsIdentStart(c)) {
      const start = i;
      i++;
      while (i < n && wgslIsIdentContinue(source.charCodeAt(i))) i++;
      push(T_IDENT, source.slice(start, i), line, col(start), 0, "");
      continue;
    }
    if (wgslIsDigit(c) || (c === 46 && i + 1 < n && wgslIsDigit(source.charCodeAt(i + 1)))) {
      const start = i;
      const startCol = col(start);
      // hexadecimal integer
      if (c === 48 && i + 1 < n && (source.charCodeAt(i + 1) === 120 || source.charCodeAt(i + 1) === 88)) {
        i += 2;
        const digitsStart = i;
        while (i < n && wgslIsHexDigit(source.charCodeAt(i))) i++;
        if (i === digitsStart) throw syntaxError({ line, col: startCol }, "hexadecimal literal has no digits");
        const next = i < n ? source.charCodeAt(i) : 0;
        if (next === 46 || next === 112 || next === 80) {
          throw syntaxError({ line, col: startCol }, "hexadecimal floating-point literals are not supported");
        }
        const digits = source.slice(digitsStart, i);
        let suffix = "";
        if (next === 105 || next === 117) {
          suffix = source.charAt(i);
          i++;
        }
        push(T_INT, source.slice(start, i), line, startCol, parseInt(digits, 16), suffix);
        continue;
      }
      let isFloat = false;
      while (i < n && wgslIsDigit(source.charCodeAt(i))) i++;
      const intEnd = i;
      if (i < n && source.charCodeAt(i) === 46) {
        isFloat = true;
        i++;
        while (i < n && wgslIsDigit(source.charCodeAt(i))) i++;
      }
      if (i < n && (source.charCodeAt(i) === 101 || source.charCodeAt(i) === 69)) {
        let j = i + 1;
        if (j < n && (source.charCodeAt(j) === 43 || source.charCodeAt(j) === 45)) j++;
        if (j < n && wgslIsDigit(source.charCodeAt(j))) {
          while (j < n && wgslIsDigit(source.charCodeAt(j))) j++;
          i = j;
          isFloat = true;
        }
      }
      const bodyEnd = i;
      let suffix = "";
      const next = i < n ? source.charCodeAt(i) : 0;
      if (next === 102 || next === 104) {
        suffix = source.charAt(i);
        i++;
        isFloat = true;
      } else if (!isFloat && (next === 105 || next === 117)) {
        suffix = source.charAt(i);
        i++;
      }
      if (i < n && wgslIsIdentContinue(source.charCodeAt(i))) {
        throw syntaxError({ line, col: startCol }, "invalid numeric literal");
      }
      const body = source.slice(start, bodyEnd);
      if (!isFloat) {
        if (intEnd - start > 1 && source.charCodeAt(start) === 48) {
          throw syntaxError({ line, col: startCol }, "integer literals must not have leading zeros");
        }
        push(T_INT, source.slice(start, i), line, startCol, Number(body), suffix);
      } else {
        push(T_FLOAT, source.slice(start, i), line, startCol, parseFloat(body), suffix);
      }
      continue;
    }
    // punctuation, longest match first
    const startCol = col(i);
    let matched = "";
    const three = i + 3 <= n ? source.slice(i, i + 3) : "";
    const two = i + 2 <= n ? source.slice(i, i + 2) : "";
    for (let k = 0; k < PUNCT3.length; k++) {
      if (PUNCT3[k] === three) matched = three;
    }
    if (matched === "") {
      for (let k = 0; k < PUNCT2.length; k++) {
        if (PUNCT2[k] === two) matched = two;
      }
    }
    if (matched === "" && PUNCT1.indexOf(source.charAt(i)) >= 0) matched = source.charAt(i);
    if (matched === "") {
      throw syntaxError({ line, col: startCol }, "unexpected character '" + source.charAt(i) + "'");
    }
    push(T_PUNCT, matched, line, startCol, 0, "");
    i += matched.length;
  }
  push(T_EOF, "", line, col(i), 0, "");
  return tokens;
}
