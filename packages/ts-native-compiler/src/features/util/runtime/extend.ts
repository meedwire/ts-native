/** `util._extend`, woven only when a source imports it. */
import { __ntsc_json_object_keys_api } from "native:ts";
import { __ntsc_process_emit_warning } from "native:process";

let __ntsc_util_extend_warned = false;

/**
 * Node's util._extend (DEP0060, warned once): the source's own keys copied onto
 * the target, last key first, as its `while (i--)` loop; a non-object source
 * leaves the target as it is.
 */
export function __ntsc_util_extend<T>(target: T, source: unknown): T {
  if (!__ntsc_util_extend_warned) {
    __ntsc_util_extend_warned = true;
    __ntsc_process_emit_warning("The `util._extend` API is deprecated. Please use Object.assign() instead.", "DeprecationWarning", "DEP0060");
  }
  if (source === null || typeof source !== "object") return target;
  const from = source as Record<string, unknown>;
  const into = target as unknown as Record<string, unknown>;
  const keys = __ntsc_json_object_keys_api(from);
  let index = keys.length;
  while (index > 0) {
    index -= 1;
    into[keys[index]!] = from[keys[index]!];
  }
  return target;
}

export { __ntsc_util_extend as _extend };
