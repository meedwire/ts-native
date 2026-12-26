import { foreign } from "native:ffi";

type __ntui_ts_string_ref = string;

const phase0 = foreign.lib("c");

const expectUtf8 = phase0.fn<(value: string) => string>("ffi_expect_utf8");
const expectTsStringRef = phase0.fn<
  (value: __ntui_ts_string_ref) => __ntui_ts_string_ref
>("ffi_expect_ts_string_ref_shape");

export function runUtf8(value: string): string {
  return expectUtf8(value);
}

export function runTsStringRef(value: __ntui_ts_string_ref): __ntui_ts_string_ref {
  return expectTsStringRef(value);
}
