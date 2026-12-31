import { __ntsc_string_data_address_native } from "native:ts";

/** Where the line of the language is in a form of one line for each (`formOf` of `features/intl/locales.ts`), after its name. */
export function __ntsc_intl_line(form: string, locale: string): number {
  const name = "\n" + locale + " \t";
  return __ntsc_string_data_address_native(form) + form.byteIndexOf(name, 0) + name.byteLength;
}
