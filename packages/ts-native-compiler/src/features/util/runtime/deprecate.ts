/** `util.deprecate`, woven only when a source imports it. */
import { __ntsc_process_emit_warning } from "native:process";

/** The codes already warned: one warning for all the functions of a code. */
const __ntsc_util_deprecated_codes: string[] = [];

export function __ntsc_util_deprecate(fn: (...args: unknown[]) => unknown, message: string, code?: string): (...args: unknown[]) => unknown {
  let warned = false;
  return (...args: unknown[]): unknown => {
    if (!warned) {
      warned = true;
      if (code === undefined) __ntsc_process_emit_warning(message, "DeprecationWarning");
      else if (!__ntsc_util_deprecated_codes.includes(code)) {
        __ntsc_util_deprecated_codes.push(code);
        __ntsc_process_emit_warning(message, "DeprecationWarning", code);
      }
    }
    return fn(...args);
  };
}

export { __ntsc_util_deprecate as deprecate };
