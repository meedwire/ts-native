/**
 * `Intl.DisplayNames` of countries and of currencies. A line of the form (`features/intl/names.ts`) has a table, or some of them with a tab between: of each
 * code, a byte that says how many the piece has, plus 32, and then `BR=Brasil`.
 */
import { mem } from "native:mem";
import { __ntsc_string_data_address_native, __ntsc_string_from_bytes_native, __ntsc_string_seal_native } from "native:ts";
import { __ntsc_intl_line } from "./form-line.ts";

export class __NtscIntlNames {
  of: (code: string) => string | undefined;

  constructor(of: (code: string) => string | undefined) {
    this.of = of;
  }
}

/** How many letters the code has from `from` to `end`, less than 0 for digits, and 0 for anything else. */
export function __ntsc_intl_names_shape(code: string, from: number, end: number): number {
  let letters = 0, digits = 0;
  for (let at = from; at < end; at++) {
    const byte = code.byteAt(at), small = byte | 32;
    if (small >= 97 && small <= 122) letters++;
    else if (byte >= 48 && byte <= 57) digits++;
    else return 0;
  }
  return digits === 0 ? letters : letters === 0 ? 0 - digits : 0;
}

/** Makes `size` letters from `at` capital ones. */
export function __ntsc_intl_names_capital(at: number, size: number): void {
  for (let index = 0; index < size; index++) mem.writeU8(at, index, mem.readU8(at + index) & 0xdf);
}

function __ntsc_intl_names_same(one: number, other: number, size: number): boolean {
  for (let index = 0; index < size; index++) if (mem.readU8(one + index) !== mem.readU8(other + index)) return false;
  return true;
}

/** The piece of a code in the table, or 0. With a `more`, the code goes on with `-` and it. */
export function __ntsc_intl_names_find(table: number, code: number, size: number, more: number, moreSize: number): number {
  const whole = moreSize === 0 ? size : size + 1 + moreSize, first = mem.readU8(code);
  let at = table, bytes = mem.readU8(at);
  while (bytes >= 32) {
    if (mem.readU8(at + 1) === first && bytes > whole + 32 && (mem.readU8(at + 1 + whole) === 61 || mem.readU8(at + 1 + whole) === 62) && __ntsc_intl_names_same(at + 1, code, size)
      && (moreSize === 0 || mem.readU8(at + 1 + size) === 45 && __ntsc_intl_names_same(at + 2 + size, more, moreSize))) return at;
    at += bytes - 31;
    bytes = mem.readU8(at);
  }
  return 0;
}

export function __ntsc_intl_names_new(form: string, locale: string, letters: number, isAbsent: number): __NtscIntlNames {
  const table = __ntsc_intl_line(form, locale);
  return new __NtscIntlNames((code) => {
    const size = code.byteLength, shape = __ntsc_intl_names_shape(code, 0, size);
    if (shape !== letters && (letters !== 2 || shape !== -3)) throw new RangeError(letters === 2 ? "Intl.DisplayNames: the code of a region is BR or 419" : "Intl.DisplayNames: the code of a currency is BRL");
    let plain = code;
    if (shape > 0) {
      plain = __ntsc_string_from_bytes_native(__ntsc_string_data_address_native(code), size);
      __ntsc_intl_names_capital(__ntsc_string_data_address_native(plain), size);
      __ntsc_string_seal_native(plain);
    }
    const found = __ntsc_intl_names_find(table, __ntsc_string_data_address_native(plain), size, 0, 0);
    if (found === 0) return isAbsent === 1 ? undefined : plain;
    return __ntsc_string_seal_native(__ntsc_string_from_bytes_native(found + size + 2, mem.readU8(found) - 33 - size));
  });
}

export function __ntsc_intl_names_of(names: __NtscIntlNames, code: string): string | undefined {
  return names.of(code);
}
