import { isDigit } from "../utils/char";
import { trim } from "../utils/string";

export function parseNumber(value: string): number | null {
  const text = trim(value);
  if (text.length === 0) return null;
  let i = 0;
  let sign = 1;
  if (text.charCodeAt(0) === 45) {
    sign = -1;
    i = 1;
  } else if (text.charCodeAt(0) === 43) {
    i = 1;
  }
  let intValue = 0;
  let hasDigit = false;
  while (i < text.length && isDigit(text.charCodeAt(i))) {
    hasDigit = true;
    intValue = intValue * 10 + (text.charCodeAt(i) - 48);
    i += 1;
  }
  let fracValue = 0;
  let fracScale = 0.1;
  let hasFraction = false;
  if (i < text.length && text.charCodeAt(i) === 46) {
    i += 1;
    while (i < text.length && isDigit(text.charCodeAt(i))) {
      hasDigit = true;
      hasFraction = true;
      fracValue = fracValue + (text.charCodeAt(i) - 48) * fracScale;
      fracScale = fracScale * 0.1;
      i += 1;
    }
  }
  if (!hasDigit || i !== text.length) return null;
  if (!hasFraction) return sign * intValue;
  return sign * (intValue + fracValue);
}
