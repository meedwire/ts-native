import { __ntsc_perf_now_value, __ntsc_perf_time_origin } from "./core.ts";

function __ntsc_perf_api_now() {
  return __ntsc_perf_now_value();
}

export const performance = {
  now: __ntsc_perf_api_now,
  timeOrigin: __ntsc_perf_time_origin,
};
