/** The language that the environment asks for (`pt_BR.UTF-8`), or "". */
import { foreign, type ptr, type utf8 } from "native:ffi";
import { __ntsc_intl_c_text } from "./c-text.ts";

const __ntsc_intl_getenv = foreign.lib("c").fn<(name: utf8) => ptr>("getenv");

export function __ntsc_intl_environment_locale(): string {
  for (const name of ["LC_ALL", "LC_MESSAGES", "LANG"]) {
    const value = __ntsc_intl_c_text(__ntsc_intl_getenv(name), 96);
    if (value !== "") return value;
  }
  return "";
}
