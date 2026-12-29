/** What an `unknown` value is, by what its runtime leaves in it: nothing here weaves the runtime of a Map, a Date or a RegExp. */
import { mem } from "native:mem";
import { __ntsc_json_plain_get_property_api, __ntsc_mem_value_address_native } from "native:ts";

export const __NTSC_BRAND_PRIMITIVE = 0;
export const __NTSC_BRAND_OBJECT = 1;
export const __NTSC_BRAND_ARRAY = 2;
export const __NTSC_BRAND_FUNCTION = 3;
export const __NTSC_BRAND_ERROR = 4;
export const __NTSC_BRAND_PROMISE = 5;
export const __NTSC_BRAND_MAP = 6;
export const __NTSC_BRAND_SET = 7;
export const __NTSC_BRAND_DATE = 8;
export const __NTSC_BRAND_REGEXP = 9;
export const __NTSC_BRAND_TYPED_ARRAY = 10;
export const __NTSC_BRAND_DATA_VIEW = 11;
export const __NTSC_BRAND_ARRAY_BUFFER = 12;

/** HeapKind (runtime/core-types.ts), the first word of what is in the heap. */
const __NTSC_BRAND_HEAP_ERROR = 4;
const __NTSC_BRAND_HEAP_TASK = 7;

export function __ntsc_util_brand(value: unknown): number {
  if (typeof value === "function") return __NTSC_BRAND_FUNCTION;
  if (typeof value !== "object" || value === null) return __NTSC_BRAND_PRIMITIVE;
  if (Array.isArray(value)) return __NTSC_BRAND_ARRAY;
  const kind = mem.readU8(__ntsc_mem_value_address_native(value), 0);
  if (kind === __NTSC_BRAND_HEAP_ERROR) return __NTSC_BRAND_ERROR;
  if (kind === __NTSC_BRAND_HEAP_TASK) return __NTSC_BRAND_PROMISE;
  if (kind !== 1) return __NTSC_BRAND_OBJECT;
  if ("__ntsc_map_kind" in value) return __NTSC_BRAND_MAP;
  if ("__ntsc_set_kind" in value) return __NTSC_BRAND_SET;
  if ("__ntsc_date_kind" in value) return __NTSC_BRAND_DATE;
  if ("__ntsc_regexp" in value) return __NTSC_BRAND_REGEXP;
  if (!("__ntsc_address" in value)) return __NTSC_BRAND_OBJECT;
  if ("__ntsc_kind" in value) return __NTSC_BRAND_TYPED_ARRAY;
  return "byteOffset" in value ? __NTSC_BRAND_DATA_VIEW : __NTSC_BRAND_ARRAY_BUFFER;
}

export function __ntsc_util_field<T>(value: unknown, name: string): T {
  return __ntsc_json_plain_get_property_api<T>(value, name);
}
