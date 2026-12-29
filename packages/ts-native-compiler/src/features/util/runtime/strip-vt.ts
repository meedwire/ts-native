/**
 * `util.stripVTControlCharacters`, woven only when a source imports it. What it takes out is what Node's regular expression matches
 * (lib/internal/util/inspect.js, `ansi`), written as a reader of bytes: a program that strips escapes does not carry the regular expressions.
 */

/** `[-a-zA-Z\d\/\\#&.:=?%@~_]`, or only the letters and digits. */
function __ntsc_vt_word(code: number, marks: boolean): boolean {
  if ((code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return true;
  return marks && "-/#&.:=?%@~_".byteIndexOf(String.fromCharCode(code)) >= 0;
}

/** After the end of a text command at `at` (BEL, ESC \ or U+009C), or -1. */
function __ntsc_vt_terminator(text: string, at: number): number {
  const code = at < text.byteLength ? text.byteAt(at) : 0;
  if (code === 7) return at + 1;
  if (at + 1 >= text.byteLength) return -1;
  const next = text.byteAt(at + 1);
  return (code === 0x1b && next === 0x5c) || (code === 0xc2 && next === 0x9c) ? at + 2 : -1;
}

/** A text command (a title, a link) whose words begin at `at`: after it, or -1. `need`: each `;` needs a word after it. */
function __ntsc_vt_command(text: string, from: number, need: boolean): number {
  const bytes = text.byteLength;
  let at = from;
  while (!need && at < bytes && __ntsc_vt_word(text.byteAt(at), false)) at += 1;
  if (need || at > from) {
    while (at < bytes && text.byteAt(at) === 59) {
      const word = at + 1;
      at = word;
      while (at < bytes && __ntsc_vt_word(text.byteAt(at), true)) at += 1;
      if (need && at === word) return -1;
    }
  }
  return __ntsc_vt_terminator(text, at);
}

/** `(?:\d{1,4}(?:;\d{0,4})*)?` and the letter that ends it: after it, or -1. A number with nothing to end it ends in its own last digit. */
function __ntsc_vt_sequence(text: string, from: number): number {
  const bytes = text.byteLength;
  let at = from, digits = 0, last = -1;
  while (at < bytes) {
    const code = text.byteAt(at);
    if (code >= 48 && code <= 57 && digits < 4) {
      digits += 1;
      last = at + 1;
    } else if (code === 59 && last >= 0) digits = 0;
    else break;
    at += 1;
  }
  const end = at < bytes ? text.byteAt(at) : 0;
  const ends = (end >= 48 && end <= 57) || (end >= 65 && end <= 80) || (end >= 82 && end <= 84) || end === 90 || end === 99 || (end >= 102 && end <= 110) ||
    (end >= 113 && end <= 117) || end === 121 || (end >= 60 && end <= 62) || end === 126;
  return ends ? at + 1 : last;
}

/** After the escape sequence whose introducer ends at `from`, or -1. */
function __ntsc_vt_end(text: string, from: number): number {
  let start = from;
  while (start < text.byteLength && "[]()#;?".byteIndexOf(String.fromCharCode(text.byteAt(start))) >= 0) start += 1;
  let end = __ntsc_vt_command(text, start, false);
  if (end < 0) end = __ntsc_vt_sequence(text, start);
  // The `;` before it may belong to the words.
  for (let at = start - 1; end < 0 && at >= from; at--) if (text.byteAt(at) === 59) end = __ntsc_vt_command(text, at, true);
  return end;
}

export function __ntsc_util_stripVTControlCharacters(text: string): string {
  if (typeof text !== "string") throw new TypeError("The \"str\" argument must be of type string");
  const bytes = text.byteLength;
  let out = "", kept = 0, at = 0;
  while (at < bytes) {
    const code = text.byteAt(at);
    const start = code === 0x1b ? at + 1 : code === 0xc2 && at + 1 < bytes && text.byteAt(at + 1) === 0x9b ? at + 2 : -1;
    const end = start < 0 ? -1 : __ntsc_vt_end(text, start);
    if (end < 0) {
      at += 1;
      continue;
    }
    out += text.byteSlice(kept, at);
    kept = at = end;
  }
  return kept === 0 ? text : out + text.byteSlice(kept);
}

export { __ntsc_util_stripVTControlCharacters as stripVTControlCharacters };
