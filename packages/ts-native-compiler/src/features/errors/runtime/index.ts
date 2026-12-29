/**
 * native:errors — the pieces of Node's lib/internal/errors.js the runtimes
 * share (one copy for buffer, path, fs, net, http, tls...): how a received
 * value is described. Internal: no d.ts, woven only when a runtime imports it.
 * Top-level names carry the __ntsc_errors_ prefix.
 */
import { __ntsc_json_plain_get_property_api } from "native:ts";

/** `__ntsc_kind` of a Uint8Array, and so of a Buffer (`__NTSC_TYPED_UINT8` of the typed arrays). */
const __NTSC_ERRORS_BYTE_VIEW = 1518206977;

/** JSON.stringify of a string (runtimes have no JSON global): quotes, backslashes and control characters escaped. */
export function __ntsc_errors_json_string(text: string): string {
  let out = "\"";
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if (code === 34) out += "\\\"";
    else if (code === 92) out += "\\\\";
    else if (code === 10) out += "\\n";
    else if (code === 13) out += "\\r";
    else if (code === 9) out += "\\t";
    else if (code === 8) out += "\\b";
    else if (code === 12) out += "\\f";
    else if (code < 32) out += "\\u00" + "0123456789abcdef".byteSlice(code >> 4, (code >> 4) + 1) + "0123456789abcdef".byteSlice(code & 15, (code & 15) + 1);
    else out += text.byteSlice(index, index + 1);
    index += 1;
  }
  return out + "\"";
}

/** Node's determineSpecificType: the "Received ..." part of ERR_INVALID_ARG_TYPE. */
export function __ntsc_errors_received(received: unknown): string {
  if (received === null) return "null";
  if (received === undefined) return "undefined";
  if (typeof received === "number") {
    if (received === 0) return 1 / received === -Infinity ? "type number (-0)" : "type number (0)";
    if (received !== received) return "type number (NaN)";
    if (received === Infinity) return "type number (Infinity)";
    if (received === -Infinity) return "type number (-Infinity)";
    return "type number (" + received + ")";
  }
  if (typeof received === "boolean") return received ? "type boolean (true)" : "type boolean (false)";
  if (typeof received === "function") {
    const name = __ntsc_json_plain_get_property_api<unknown>(received, "name");
    return "function " + (typeof name === "string" ? name : "");
  }
  if (typeof received === "string") {
    // Node cuts a string longer than 28 characters to 25 and "..." before quoting it.
    const shown = received.length > 28 ? received.slice(0, 25) + "..." : received;
    return shown.byteIndexOf("'") < 0 ? "type string ('" + shown + "')" : "type string (" + __ntsc_errors_json_string(shown) + ")";
  }
  if (typeof received === "symbol") return "type symbol (" + String(received) + ")";
  if (typeof received === "object") {
    // Node names the constructor; here an Array, a byte view or a plain object.
    if (Array.isArray(received)) return "an instance of Array";
    // The mark of a byte view, not its class: naming the class here weaves the typed arrays into every program that words an error.
    if (__ntsc_json_plain_get_property_api(received, "__ntsc_kind") === __NTSC_ERRORS_BYTE_VIEW) return "an instance of Buffer";
    return "an instance of Object";
  }
  return "type " + typeof received;
}

/** util.inspect of a string, as ERR_INVALID_ARG_VALUE shows it: single quotes, double when it has one, backticks when it has both. */
export function __ntsc_errors_inspect_string(text: string): string {
  if (text.byteIndexOf("'") < 0) return "'" + text + "'";
  if (text.byteIndexOf("\"") < 0) return "\"" + text + "\"";
  if (text.byteIndexOf("`") < 0 && text.byteIndexOf("${") < 0) return "`" + text + "`";
  let out = "'";
  let index = 0;
  while (index < text.byteLength) {
    const piece = text.byteSlice(index, index + 1);
    out += piece === "'" ? "\\'" : piece;
    index += 1;
  }
  return out + "'";
}

export function __ntsc_errors_with_code<T extends Error>(error: T, code: string): T {
  (error as unknown as Record<string, unknown>).code = code;
  return error;
}

/** "property" for a dotted name (`options.key`), "argument" otherwise, as Node words its validator errors. */
function __ntsc_errors_name_kind(name: string): string {
  return name.byteIndexOf(".") >= 0 ? "property" : "argument";
}

/** Node's ERR_INVALID_ARG_TYPE: `expected` is the wording after "must be" ("of type string", "an instance of Buffer, ..."). */
export function __ntsc_errors_invalid_arg_type(name: string, expected: string, value: unknown): TypeError {
  return __ntsc_errors_with_code(new TypeError("The \"" + name + "\" " + __ntsc_errors_name_kind(name) + " must be " + expected +
    ". Received " + __ntsc_errors_received(value)), "ERR_INVALID_ARG_TYPE");
}

/** Node's ERR_INVALID_ARG_VALUE: `inspected` is util.inspect of the value (cut at 128 characters, as Node does). */
export function __ntsc_errors_invalid_arg_value(name: string, inspected: string, reason: string = "is invalid"): TypeError {
  const shown = inspected.length > 128 ? inspected.slice(0, 128) + "..." : inspected;
  return __ntsc_errors_with_code(new TypeError("The " + __ntsc_errors_name_kind(name) + " '" + name + "' " + reason + ". Received " + shown), "ERR_INVALID_ARG_VALUE");
}

/** Node's addNumericalSeparator: "-2_147_483_648" style groups of three. */
function __ntsc_errors_numerical_separator(text: string): string {
  let out = "";
  let index = text.byteLength;
  const start = text.byteSlice(0, 1) === "-" ? 1 : 0;
  while (index >= start + 4) {
    out = "_" + text.byteSlice(index - 3, index) + out;
    index -= 3;
  }
  return text.byteSlice(0, index) + out;
}

/** Node's ERR_OUT_OF_RANGE for a number: an integer beyond 2^32 shown with separators. */
export function __ntsc_errors_out_of_range(name: string, range: string, value: number): RangeError {
  const magnitude = value < 0 ? -value : value;
  const separated = magnitude > 4294967296 && magnitude !== Infinity && Math.floor(value) === value;
  const received = separated ? __ntsc_errors_numerical_separator("" + value) : "" + value;
  return __ntsc_errors_with_code(new RangeError("The value of \"" + name + "\" is out of range. It must be " + range + ". Received " + received), "ERR_OUT_OF_RANGE");
}

/** Node's AbortError(message = "The operation was aborted", { cause }): name AbortError, code ABORT_ERR. */
export function __ntsc_errors_abort_error(cause?: unknown, message?: string): Error {
  const error = new Error(message === undefined ? "The operation was aborted" : message);
  error.name = "AbortError";
  __ntsc_errors_with_code(error, "ABORT_ERR");
  if (cause !== undefined) (error as unknown as Record<string, unknown>).cause = cause;
  return error;
}
