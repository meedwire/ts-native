export function isWhitespace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

export function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

export function isAlpha(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

export function isNameStart(code: number): boolean {
  return isAlpha(code) || code === 95 || code === 45;
}

export function isNameChar(code: number): boolean {
  return isNameStart(code) || isDigit(code);
}
