/**
 * `Intl.DisplayNames` of languages: `pt-BR` is `português (Brasil)`, and `zh-Hans` has a name of its own. The line of the form has four tables: the names of
 * a language with a script or a region, the scripts, the regions, and the languages, where `por>pt` and `sh>sr-Latn` are other names of a language.
 */
import { mem } from "native:mem";
import { __ntsc_string_data_address_native, __ntsc_string_from_bytes_native, __ntsc_string_seal_native } from "native:ts";
import { __ntsc_intl_line } from "./form-line.ts";
import { __NtscIntlNames, __ntsc_intl_names_capital, __ntsc_intl_names_find, __ntsc_intl_names_shape } from "./names.ts";

/** The code in its usual letters, `zh-Hans-CN`, kept here while its bytes are read. */
let __ntsc_intl_names_code = "";

function __ntsc_intl_names_next(table: number): number {
  let at = table;
  while (mem.readU8(at) >= 32) at += mem.readU8(at) - 31;
  return at + 1;
}

function __ntsc_intl_names_end(code: string, from: number): number {
  let end = from;
  while (end < code.byteLength && code.byteAt(end) !== 45) end++;
  return end;
}

/** The text of the pieces, one after the other: two numbers for each, its address and how many bytes it has. */
function __ntsc_intl_names_write(name: number, nameSize: number, script: number, scriptSize: number, region: number, regionSize: number): string {
  const both = scriptSize > 0 && regionSize > 0, more = scriptSize + regionSize;
  const text = __ntsc_string_from_bytes_native(0, nameSize + (more === 0 ? 0 : more + (both ? 5 : 3))), start = __ntsc_string_data_address_native(text);
  mem.copy(start, name, nameSize);
  if (more > 0) {
    let to = start + nameSize;
    mem.writeU8(to, 0, 32);
    mem.writeU8(to, 1, 40);
    to += 2;
    mem.copy(to, script, scriptSize);
    to += scriptSize;
    if (both) {
      mem.writeU8(to, 0, 44);
      mem.writeU8(to, 1, 32);
      to += 2;
    }
    mem.copy(to, region, regionSize);
    mem.writeU8(to, regionSize, 41);
  }
  return __ntsc_string_seal_native(text);
}

/** The code with a small language, a script with one capital and a capital region. */
function __ntsc_intl_names_usual(code: string, languageSize: number, script: number, region: number, regionSize: number): string {
  const text = __ntsc_string_from_bytes_native(__ntsc_string_data_address_native(code), code.byteLength), start = __ntsc_string_data_address_native(text);
  const small = script > 0 ? script + 4 : languageSize;
  for (let at = 0; at < small; at++) mem.writeU8(start, at, code.byteAt(at) | 32);
  if (script > 0) __ntsc_intl_names_capital(start + script, 1);
  if (regionSize === 2) __ntsc_intl_names_capital(start + region, 2);
  return __ntsc_string_seal_native(text);
}

export function __ntsc_intl_names_language(form: string, locale: string, isAbsent: number): __NtscIntlNames {
  const own = __ntsc_intl_line(form, locale), scripts = __ntsc_intl_names_next(own), regions = __ntsc_intl_names_next(scripts), languages = __ntsc_intl_names_next(regions);
  return new __NtscIntlNames((code) => {
    const all = code.byteLength;
    let size = __ntsc_intl_names_end(code, 0), end = size, scriptAt = 0, regionAt = 0, regionSize = 0;
    let isRight = size !== 4 && size < 9 && __ntsc_intl_names_shape(code, 0, size) > 1;
    if (isRight && end < all) {
      let next = __ntsc_intl_names_end(code, end + 1), shape = __ntsc_intl_names_shape(code, end + 1, next);
      if (shape === 4) {
        scriptAt = end + 1;
        end = next;
        if (end < all) {
          next = __ntsc_intl_names_end(code, end + 1);
          shape = __ntsc_intl_names_shape(code, end + 1, next);
        }
      }
      if (end < all && (shape === 2 || shape === -3)) {
        regionAt = end + 1;
        regionSize = next - end - 1;
        end = next;
      }
      isRight = end === all;
    }
    if (!isRight) throw new RangeError("Intl.DisplayNames: the code of a language is pt, pt-BR, zh-Hans or zh-Hans-CN, and \"" + code + "\" has something else");
    __ntsc_intl_names_code = __ntsc_intl_names_usual(code, size, scriptAt, regionAt, regionSize);
    const start = __ntsc_string_data_address_native(__ntsc_intl_names_code);
    let language = start, script = start + scriptAt, scriptSize = scriptAt > 0 ? 4 : 0, region = start + regionAt;
    let found = __ntsc_intl_names_find(languages, language, size, 0, 0);
    if (found !== 0 && mem.readU8(found + 1 + size) === 62) {
      // `sh>sr-Latn`: the script or the region of the other name is only for a code without one.
      const last = found + mem.readU8(found) - 31;
      language = found + size + 2;
      let at = language;
      while (at < last && mem.readU8(at) !== 45) at++;
      size = at - language;
      if (last - at === 5 && scriptSize === 0) {
        script = at + 1;
        scriptSize = 4;
      } else if (last - at === 3 && regionSize === 0) {
        region = at + 1;
        regionSize = 2;
      }
      found = __ntsc_intl_names_find(languages, language, size, 0, 0);
    }
    if (scriptSize === 0 !== (regionSize === 0)) {
      const moreSize = scriptSize + regionSize, whole = __ntsc_intl_names_find(own, language, size, scriptSize === 0 ? region : script, moreSize);
      if (whole !== 0) return __ntsc_intl_names_write(whole + size + moreSize + 3, mem.readU8(whole) - 34 - size - moreSize, 0, 0, 0, 0);
    }
    if (found === 0) {
      if (isAbsent === 1) return undefined;
    } else {
      language = found + size + 2;
      size = mem.readU8(found) - 33 - size;
    }
    if (scriptSize > 0) {
      const known = __ntsc_intl_names_find(scripts, script, 4, 0, 0);
      if (known !== 0) {
        script = known + 6;
        scriptSize = mem.readU8(known) - 37;
      } else if (isAbsent === 1) return undefined;
    }
    if (regionSize > 0) {
      const known = __ntsc_intl_names_find(regions, region, regionSize, 0, 0);
      if (known !== 0) {
        region = known + regionSize + 2;
        regionSize = mem.readU8(known) - 33 - regionSize;
      } else if (isAbsent === 1) return undefined;
    }
    return __ntsc_intl_names_write(language, size, script, scriptSize, region, regionSize);
  });
}
