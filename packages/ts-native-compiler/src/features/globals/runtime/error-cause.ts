/** `new Error(message, { cause })`, woven only when a source writes it. */
import { __ntsc_json_plain_set_property_api } from "native:ts";

export function __ntsc_error_with_cause(error: unknown, cause: unknown): unknown {
  __ntsc_json_plain_set_property_api(error, "cause", cause);
  return error;
}
