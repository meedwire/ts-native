import "native:string";
import { isNameChar, isWhitespace } from "../utils/char";
import { eqIgnoreCase, lower, trim } from "../utils/string";

// The value of `content`: each part is a text, after `=`, or the name of an attribute of the element, after `@`. Undefined: there is no box,
// because it says so (`none`, `normal`) or has something that is not read (`counter()`, `url()`, quotes).
export function parseContent(raw: string): string[] | undefined {
  const out: string[] = [];
  let i = 0;
  while (i < raw.length) {
    const code = raw.charCodeAt(i);
    if (isWhitespace(code)) { i += 1; continue; }
    // What comes after it is for who hears the page.
    if (code === 47) break;
    let end = i + 1;
    if (code === 34 || code === 39) {
      let text = "=";
      while (end < raw.length && raw.charCodeAt(end) !== code) {
        if (raw.charCodeAt(end) !== 92) { text += raw.charAt(end); end += 1; continue; }
        const digits = hexEnd(raw, end + 1);
        // An escaped line break joins two lines of the sheet.
        if (digits === end + 1) { if (raw.charCodeAt(digits) !== 10) text += raw.charAt(digits); end = digits + 1; continue; }
        const point = Number.parseInt(raw.slice(end + 1, digits), 16);
        text += String.fromCodePoint(point === 0 || point > 0x10ffff ? 0xfffd : point);
        end = digits < raw.length && isWhitespace(raw.charCodeAt(digits)) ? digits + 1 : digits;
      }
      if (end >= raw.length) return undefined;
      out.push(text);
      i = end + 1;
      continue;
    }
    while (end < raw.length && isNameChar(raw.charCodeAt(end))) end += 1;
    const close = raw.indexOf(")", end);
    if (!eqIgnoreCase(raw.slice(i, end), "attr") || raw.charCodeAt(end) !== 40 || close < 0) return undefined;
    const name = lower(trim(raw.slice(end + 1, close)));
    for (let k = 0; k < name.length; k++) if (!isNameChar(name.charCodeAt(k))) return undefined;
    out.push("@" + name);
    i = close + 1;
  }
  return out.length === 0 ? undefined : out;
}
function hexEnd(text: string, start: number): number {
  let i = start;
  while (i < text.length && i < start + 6) {
    const code = text.charCodeAt(i) | 32;
    if (!((code >= 48 && code <= 57 && text.charCodeAt(i) === code) || (code >= 97 && code <= 102))) break;
    i += 1;
  }
  return i;
}
