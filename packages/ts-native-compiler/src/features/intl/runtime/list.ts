/**
 * `Intl.ListFormat`. A line of the form (`features/intl/words.ts`): whether the last item can change what comes before it (0 no, 1 as `y` to `e` in Spanish,
 * 2 as `o` to `u`), and what goes between two items, after the first, between two of the middle and before the last, then, of a line that can change, what
 * goes between two and before the last one after it did: each piece after a byte that says how many it has, plus 32.
 */
import { mem } from "native:mem";
import { __ntsc_string_data_address_native, __ntsc_string_from_bytes_native, __ntsc_string_seal_native } from "native:ts";
import { __ntsc_intl_line } from "./form-line.ts";

interface __NtscIntlListPart {
  type: "element" | "literal";
  value: string;
}

export class __NtscIntlList {
  change: number;
  pieces: string[];

  constructor(form: string, locale: string) {
    const line = __ntsc_intl_line(form, locale);
    this.change = mem.readU8(line) - 48;
    this.pieces = [];
    let at = line + 1;
    while (mem.readU8(at) !== 10) {
      const size = mem.readU8(at) - 32;
      this.pieces.push(__ntsc_string_seal_native(__ntsc_string_from_bytes_native(at + 1, size)));
      at += size + 1;
    }
  }
}

export function __ntsc_intl_list_new(form: string, locale: string): __NtscIntlList {
  return new __NtscIntlList(form, locale);
}

/** `y` is `e` before the sound of an i (`hijo`, not `hielo`), and `o` is `u` before the one of an o (`hora`, `8`, `11 de mayo`), as the ICU hears them. */
function __ntsc_intl_list_changes(change: number, item: string): boolean {
  if (change === 0 || item === "") return false;
  // With this bit a letter is a small one.
  const first = item.byteAt(0) | 32, second = item.byteLength > 1 ? item.byteAt(1) | 32 : 0, third = item.byteLength > 2 ? item.byteAt(2) | 32 : 0, letter = change === 1 ? 105 : 111;
  if (first === letter || first === 104 && second === letter && (change === 2 || third !== 97 && third !== 101)) return true;
  return change === 2 && (first === 56 || first === 49 && second === 49 && (item.byteLength === 2 || item.byteAt(2) === 32));
}

/** What goes before the item at `index`, that is not the first. */
function __ntsc_intl_list_before(format: __NtscIntlList, list: readonly string[], index: number): string {
  const { change, pieces } = format, last = list.length - 1;
  if (index < last) return pieces[index === 1 ? 1 : 2]!;
  const place = last === 1 ? 0 : 3;
  return pieces[!__ntsc_intl_list_changes(change, list[last]!) ? place : place === 0 ? 4 : 5]!;
}

export function __ntsc_intl_list_format(format: __NtscIntlList, list: readonly string[]): string {
  if (list.length === 0) return "";
  if (list.length === 1) return list[0]!;
  let size = list[0]!.byteLength;
  for (let index = 1; index < list.length; index++) size += __ntsc_intl_list_before(format, list, index).byteLength + list[index]!.byteLength;
  const text = __ntsc_string_from_bytes_native(0, size);
  let to = __ntsc_string_data_address_native(text);
  for (let index = 0; index < list.length; index++) {
    if (index > 0) to = __ntsc_intl_list_copy(__ntsc_intl_list_before(format, list, index), to);
    to = __ntsc_intl_list_copy(list[index]!, to);
  }
  return __ntsc_string_seal_native(text);
}

/** Writes the text at `to`, and gives where the next one goes. */
function __ntsc_intl_list_copy(text: string, to: number): number {
  const size = text.byteLength;
  mem.copy(to, __ntsc_string_data_address_native(text), size);
  return to + size;
}

export function __ntsc_intl_list_parts(format: __NtscIntlList, list: readonly string[]): __NtscIntlListPart[] {
  const parts: __NtscIntlListPart[] = [];
  for (let index = 0; index < list.length; index++) {
    if (index > 0) parts.push({ type: "literal", value: __ntsc_intl_list_before(format, list, index) });
    parts.push({ type: "element", value: list[index]! });
  }
  return parts;
}
