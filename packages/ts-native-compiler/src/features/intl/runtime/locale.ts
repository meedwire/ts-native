/**
 * The language of a call without one: the one of the system when the form has it, else another of the same language (`pt-PT` for `pt-BR`), else the first
 * that the program names. It is read once.
 */
import { __ntsc_intl_system_locale } from "./system-locale.ts";

let __ntsc_intl_system = "";

/** `pt_BR.UTF-8` and `pt-BR` are the same. */
function __ntsc_intl_tag(name: string): string {
  let end = 0;
  while (end < name.byteLength && name.byteAt(end) !== 46 && name.byteAt(end) !== 64) end += 1;
  const separator = name.byteIndexOf("_", 0);
  return separator < 0 ? name.byteSlice(0, end) : name.byteSlice(0, separator) + "-" + name.byteSlice(separator + 1, end);
}

/** The first name of the form from the byte `from`: up to a tab, or to the currency that comes after a line feed. */
function __ntsc_intl_name_at(form: string, from: number): string {
  let end = from;
  while (form.byteAt(end) !== 9 && form.byteAt(end) !== 32) end += 1;
  return form.byteSlice(from, end);
}

export function __ntsc_intl_locale(form: string): string {
  if (__ntsc_intl_system === "") __ntsc_intl_system = __ntsc_intl_tag(__ntsc_intl_system_locale()) + "-";
  let name = __ntsc_intl_system;
  while (name.byteLength > 1) {
    const at = form.byteIndexOf("\n" + name.byteSlice(0, name.byteLength - 1), 0);
    if (at >= 0) return __ntsc_intl_name_at(form, at + 1);
    // `pt-BR-` is then `pt-`.
    let end = name.byteLength - 1;
    while (end > 0 && name.byteAt(end - 1) !== 45) end -= 1;
    name = name.byteSlice(0, end);
  }
  return __ntsc_intl_name_at(form, 1);
}
