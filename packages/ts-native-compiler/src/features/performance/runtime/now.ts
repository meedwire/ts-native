import { __ntsc_perf_now_native as __ntsc_perf_now_native_impl } from "native:ts";

function __ntsc_perf_api_now() {
  return __ntsc_perf_now_native_impl();
}

export const performance = {
  now: __ntsc_perf_api_now,
};
