/** In macOS the environment speaks first, as in Node; a program that the person opened from the Finder has no `LANG`. */
import { __ntsc_intl_apple_locale } from "./apple-locale.ts";
import { __ntsc_intl_environment_locale } from "./environment-locale.ts";

export function __ntsc_intl_system_locale(): string {
  const value = __ntsc_intl_environment_locale();
  return value === "" ? __ntsc_intl_apple_locale() : value;
}
