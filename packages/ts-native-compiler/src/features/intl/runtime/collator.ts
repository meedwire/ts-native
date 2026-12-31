/** `Intl.Collator`: `localeCompare` with its options read once. `mode` is the one of `features/string/unicode.ts`. */
import { __ntsc_string_locale_compare } from "../../string/runtime/collate.ts";

export class __NtscIntlCollator {
  /** The same function every time it is read, as in JavaScript, so that `names.sort(order.compare)` works. */
  compare: (one: string, other: string) => number;

  constructor(compare: (one: string, other: string) => number) {
    this.compare = compare;
  }
}

export function __ntsc_intl_collator_new(mode: number, _locale: string): __NtscIntlCollator {
  return new __NtscIntlCollator((one, other) => __ntsc_string_locale_compare(one, other, mode));
}

export function __ntsc_intl_collator_compare(order: __NtscIntlCollator, one: string, other: string): number {
  return order.compare(one, other);
}

export function __ntsc_intl_collator_bound(order: __NtscIntlCollator): (one: string, other: string) => number {
  return order.compare;
}
