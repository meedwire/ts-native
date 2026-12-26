/** An error that says what caused it, which `new Error(message, { cause })` does not keep yet (KNOWN_ISSUES). */
import { __ntsc_json_plain_set_property_api } from "native:ts";

export function __ntsc_web_type_error(message: string, cause: unknown): TypeError {
  const error = new TypeError(message);
  __ntsc_json_plain_set_property_api(error, "cause", cause);
  return error;
}
