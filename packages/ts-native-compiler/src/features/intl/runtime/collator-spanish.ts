import { __NtscIntlCollator, __ntsc_intl_collator_new } from "./collator.ts";
import { __ntsc_intl_spanish_compare } from "./spanish.ts";

/** `Intl.Collator` of a call that can be in Spanish. */
export function __ntsc_intl_collator_spanish(mode: number, locale: string): __NtscIntlCollator {
  return locale === "es" ? new __NtscIntlCollator((one, other) => __ntsc_intl_spanish_compare(one, other, mode)) : __ntsc_intl_collator_new(mode, locale);
}
