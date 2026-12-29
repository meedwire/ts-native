/**
 * native:string's dispatcher for a string method called on a receiver typed
 * `any`/`unknown` (KNOWN_ISSUES §225). Its own module: woven only when the
 * program has such a call, so a program that only uses typed strings keeps its
 * canonical codegen (no dynamic property helper).
 */
import { __ntsc_json_plain_get_property_api } from "native:ts";
import { __ntsc_string_to_lower_case_api, __ntsc_string_to_upper_case_api } from "./case.ts";
import { __ntsc_string_code_point_at_api, __ntsc_string_is_well_formed_api } from "./code-points.ts";
import {
  __ntsc_string_at_api,
  __ntsc_string_byte_at_api,
  __ntsc_string_byte_index_of_api,
  __ntsc_string_byte_last_index_of_api,
  __ntsc_string_byte_slice_api,
  __ntsc_string_char_at_api,
  __ntsc_string_char_code_at_api,
  __ntsc_string_ends_with_api,
  __ntsc_string_includes_api,
  __ntsc_string_index_of_api,
  __ntsc_string_last_index_of_api,
  __ntsc_string_pad_end_api,
  __ntsc_string_pad_start_api,
  __ntsc_string_repeat_api,
  __ntsc_string_replace_all_api,
  __ntsc_string_replace_api,
  __ntsc_string_slice_api,
  __ntsc_string_split_api,
  __ntsc_string_starts_with_api,
  __ntsc_string_substring_api,
  __ntsc_string_trim_api,
  __ntsc_string_trim_end_api,
  __ntsc_string_trim_start_api,
} from "./index";

/**
 * A string method called on a receiver the checker cannot type (`any` or
 * `unknown`, e.g. narrowed by `Array.isArray`): the string operation when the
 * value is a string at run time, else the receiver's own method, as
 * JavaScript calls it (KNOWN_ISSUES §225). A string has no own methods: the
 * dynamic read used to give undefined and the call failed.
 */
export function __ntsc_string_method_dynamic(receiver: unknown, name: string, args: unknown[]): unknown {
  if (typeof receiver === "string") {
    const a0 = args.length > 0 ? args[0] : undefined;
    const a1 = args.length > 1 ? args[1] : undefined;
    const searchIsString = typeof a0 === "string";
    switch (name) {
      case "charCodeAt": return __ntsc_string_char_code_at_api(receiver, a0 as number | undefined);
      case "codePointAt": return __ntsc_string_code_point_at_api(receiver, a0 as number | undefined);
      case "isWellFormed": return __ntsc_string_is_well_formed_api(receiver);
      case "byteAt": return __ntsc_string_byte_at_api(receiver, a0 as number | undefined);
      case "byteSlice": return __ntsc_string_byte_slice_api(receiver, a0 as number | undefined, a1 as number | undefined);
      case "byteIndexOf": return __ntsc_string_byte_index_of_api(receiver, String(a0), a1 as number | undefined);
      case "byteLastIndexOf": return __ntsc_string_byte_last_index_of_api(receiver, String(a0), a1 as number | undefined);
      case "charAt": return __ntsc_string_char_at_api(receiver, a0 as number | undefined);
      case "slice": return __ntsc_string_slice_api(receiver, a0 as number | undefined, a1 as number | undefined);
      case "substring": return __ntsc_string_substring_api(receiver, a0 as number | undefined, a1 as number | undefined);
      case "indexOf": return __ntsc_string_index_of_api(receiver, String(a0), a1 as number | undefined);
      case "lastIndexOf": return __ntsc_string_last_index_of_api(receiver, String(a0), a1 as number | undefined);
      case "startsWith": return __ntsc_string_starts_with_api(receiver, String(a0), a1 as number | undefined);
      case "endsWith": return __ntsc_string_ends_with_api(receiver, String(a0), a1 as number | undefined);
      case "includes": return __ntsc_string_includes_api(receiver, String(a0), a1 as number | undefined);
      case "toLowerCase": return __ntsc_string_to_lower_case_api(receiver);
      case "toUpperCase": return __ntsc_string_to_upper_case_api(receiver);
      case "trim": return __ntsc_string_trim_api(receiver);
      case "trimStart": return __ntsc_string_trim_start_api(receiver);
      case "trimEnd": return __ntsc_string_trim_end_api(receiver);
      case "repeat": return __ntsc_string_repeat_api(receiver, a0 as number);
      case "padStart": return __ntsc_string_pad_start_api(receiver, a0 as number, a1 as string | undefined);
      case "padEnd": return __ntsc_string_pad_end_api(receiver, a0 as number, a1 as string | undefined);
      case "at": return __ntsc_string_at_api(receiver, a0 as number);
      // A RegExp search goes to the regexp runtime's lowering; only text searches here.
      case "split": if (a0 === undefined || searchIsString) return __ntsc_string_split_api(receiver, a0 as string | undefined, a1 as number | undefined); break;
      case "replace": if (searchIsString && typeof a1 === "string") return __ntsc_string_replace_api(receiver, a0 as string, a1); break;
      case "replaceAll": if (searchIsString && typeof a1 === "string") return __ntsc_string_replace_all_api(receiver, a0 as string, a1); break;
      default: break;
    }
    throw new TypeError("receiver." + name + " is not supported here for this argument");
  }
  const method = __ntsc_json_plain_get_property_api<unknown>(receiver, name);
  if (typeof method !== "function") throw new TypeError("receiver." + name + " is not a function");
  return (method as (...values: unknown[]) => unknown).apply(receiver, args);
}
