/**
 * The text of an object in a string conversion (`"" + o`, `${o}`, String(o)),
 * as ECMAScript's ToPrimitive then ToString: an instance's valueOf (for `+`,
 * the default hint) or toString method, Array.prototype.toString (elements
 * joined with ","), Error.prototype.toString ("Name: message"), else
 * "[object Object]". Woven when a source converts a value of object type to
 * text; the emitter calls it for heap objects, arrays, errors and functions.
 */
import { abi } from "native:ffi";
import { __ntsc_json_plain_get_property_api } from "native:ts";

type __NtscTextMethod = () => unknown;

function __ntsc_value_text_primitive(value: unknown): string | null {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string") return value;
  if (typeof value === "number") return "" + value;
  if (typeof value === "boolean") return value ? "true" : "false";
  return null;
}

export function __ntsc_value_text(value: unknown, defaultHint: boolean): string {
  const primitive = __ntsc_value_text_primitive(value);
  if (primitive !== null) return primitive;
  if (Array.isArray(value)) {
    const items = value as unknown[];
    let out = "";
    let index = 0;
    while (index < items.length) {
      if (index > 0) out = out + ",";
      const item = items[index];
      if (item !== null && item !== undefined) out = out + __ntsc_value_text(item, false);
      index += 1;
    }
    return out;
  }
  if (typeof value === "function") return "function () { [native code] }";
  if (defaultHint) {
    // By name at run time: a cast to a structural type would read a fixed slot.
    const valueOf = __ntsc_json_plain_get_property_api<unknown>(value, "valueOf");
    if (typeof valueOf === "function") {
      const result = (valueOf as __NtscTextMethod).call(value);
      const text = __ntsc_value_text_primitive(result);
      if (text !== null) return text;
    }
  }
  const toString = __ntsc_json_plain_get_property_api<unknown>(value, "toString");
  if (typeof toString === "function") {
    const result = (toString as __NtscTextMethod).call(value);
    const text = __ntsc_value_text_primitive(result);
    if (text !== null) return text;
  }
  if (value instanceof Error) {
    const name = value.name === undefined ? "Error" : value.name;
    return value.message.length > 0 ? name + ": " + value.message : name;
  }
  return "[object Object]";
}

/** `"" + o` / String(o) / `${o}` of the runtime core (the default hint tries valueOf first). */
@abi("value")
function ntsc_value_to_string_runtime(value: unknown): string {
  return __ntsc_value_text(value, true);
}
