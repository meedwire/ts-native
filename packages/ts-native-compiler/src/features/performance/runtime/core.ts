import {
  __ntsc_array_push_native as __ntsc_array_push_native_impl,
  __ntsc_number_sub_native as __ntsc_number_sub_native_impl,
  __ntsc_perf_now_native as __ntsc_perf_now_native_impl,
  __ntsc_perf_time_origin_native as __ntsc_perf_time_origin_native_impl,
} from "native:ts";

export function __ntsc_perf_append(to: __NtscPerformanceEntry[], entry: __NtscPerformanceEntry): void {
  __ntsc_array_push_native_impl(to, entry);
}

export function __ntsc_number_sub_native(left: number, right: number): number {
  return __ntsc_number_sub_native_impl(left, right);
}

export type __NtscPerformanceEntry = {
  name: string;
  entryType: string;
  startTime: number;
  duration: number;
};

export type __NtscPerformanceObject = {
  now?: () => number;
  timeOrigin?: number;
  mark?: (name: string) => void;
  measure?: (name: string, startMark?: string, endMark?: string) => void;
  clearMarks?: (name?: string) => void;
  clearMeasures?: (name?: string) => void;
  getEntries?: () => __NtscPerformanceEntry[];
  getEntriesByType?: (entryType: string) => __NtscPerformanceEntry[];
  getEntriesByName?: (
    name: string,
    entryType?: string,
  ) => __NtscPerformanceEntry[];
};

export let __ntsc_perf_time_origin = __ntsc_perf_time_origin_native_impl();

export function __ntsc_perf_now_value(): number {
  return __ntsc_perf_now_native_impl();
}
