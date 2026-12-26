import {
  __ntsc_number_ge_native,
  __ntsc_number_sub_native,
  __ntsc_perf_now_value,
  __ntsc_perf_time_origin,
  type __NtscPerformanceEntry,
  type __NtscPerformanceObject,
} from "./core.ts";

type __NtscPerformanceList = {
  getEntries: () => __NtscPerformanceEntry[];
  getEntriesByType: (entryType: string) => __NtscPerformanceEntry[];
  getEntriesByName: (
    name: string,
    entryType?: string,
  ) => __NtscPerformanceEntry[];
};

let __ntsc_perf_mark_count = 0;
let __ntsc_perf_mark_name_0 = "";
let __ntsc_perf_mark_name_1 = "";
let __ntsc_perf_mark_time_0 = 0;
let __ntsc_perf_mark_time_1 = 0;

let __ntsc_perf_entry_count = 0;
let __ntsc_perf_entry_name_0 = "";
let __ntsc_perf_entry_name_1 = "";
let __ntsc_perf_entry_type_0 = "";
let __ntsc_perf_entry_type_1 = "";
let __ntsc_perf_entry_start_0 = 0;
let __ntsc_perf_entry_start_1 = 0;
let __ntsc_perf_entry_duration_0 = 0;
let __ntsc_perf_entry_duration_1 = 0;

let __ntsc_perf_notify_pending = 0;
let __ntsc_perf_observer_active = 0;
let __ntsc_perf_observer_cb:
  | ((list: __NtscPerformanceList, observer: unknown) => void)
  | undefined = undefined;
let __ntsc_perf_observer_ref: unknown = undefined;

function __ntsc_perf_find_mark(name: string): number {
  if (__ntsc_perf_mark_count > 0 && __ntsc_perf_mark_name_0 === name) {
    return __ntsc_perf_mark_time_0;
  }
  if (__ntsc_perf_mark_count > 1 && __ntsc_perf_mark_name_1 === name) {
    return __ntsc_perf_mark_time_1;
  }
  return -1;
}

function __ntsc_perf_set_mark(name: string, t: number) {
  if (__ntsc_perf_mark_count <= 0) {
    __ntsc_perf_mark_name_0 = name;
    __ntsc_perf_mark_time_0 = t;
    __ntsc_perf_mark_count = 1;
    return;
  }
  if (__ntsc_perf_mark_name_0 === name) {
    __ntsc_perf_mark_time_0 = t;
    return;
  }
  if (__ntsc_perf_mark_count === 1) {
    __ntsc_perf_mark_name_1 = name;
    __ntsc_perf_mark_time_1 = t;
    __ntsc_perf_mark_count = 2;
    return;
  }
  if (__ntsc_perf_mark_name_1 === name) {
    __ntsc_perf_mark_time_1 = t;
    return;
  }
  __ntsc_perf_mark_name_1 = name;
  __ntsc_perf_mark_time_1 = t;
}

function __ntsc_perf_push_entry(
  name: string,
  entryType: string,
  startTime: number,
  duration: number,
) {
  if (__ntsc_perf_entry_count <= 0) {
    __ntsc_perf_entry_name_0 = name;
    __ntsc_perf_entry_type_0 = entryType;
    __ntsc_perf_entry_start_0 = startTime;
    __ntsc_perf_entry_duration_0 = duration;
    __ntsc_perf_entry_count = 1;
  } else {
    __ntsc_perf_entry_name_1 = name;
    __ntsc_perf_entry_type_1 = entryType;
    __ntsc_perf_entry_start_1 = startTime;
    __ntsc_perf_entry_duration_1 = duration;
    __ntsc_perf_entry_count = 2;
  }
  __ntsc_perf_notify_pending = 1;
}

function __ntsc_perf_entry_obj_0(): __NtscPerformanceEntry {
  return {
    name: __ntsc_perf_entry_name_0,
    entryType: __ntsc_perf_entry_type_0,
    startTime: __ntsc_perf_entry_start_0,
    duration: __ntsc_perf_entry_duration_0,
  };
}

function __ntsc_perf_entry_obj_1(): __NtscPerformanceEntry {
  return {
    name: __ntsc_perf_entry_name_1,
    entryType: __ntsc_perf_entry_type_1,
    startTime: __ntsc_perf_entry_start_1,
    duration: __ntsc_perf_entry_duration_1,
  };
}

function __ntsc_perf_get_entries_all(): __NtscPerformanceEntry[] {
  if (__ntsc_perf_entry_count <= 0) return [];
  if (__ntsc_perf_entry_count === 1) return [__ntsc_perf_entry_obj_0()];
  return [__ntsc_perf_entry_obj_0(), __ntsc_perf_entry_obj_1()];
}

function __ntsc_perf_get_entries_by_type(
  entryType: string,
): __NtscPerformanceEntry[] {
  if (__ntsc_perf_entry_count <= 0) return [];
  if (__ntsc_perf_entry_count === 1) {
    return __ntsc_perf_entry_type_0 === entryType
      ? [__ntsc_perf_entry_obj_0()]
      : [];
  }
  if (
    __ntsc_perf_entry_type_0 === entryType &&
    __ntsc_perf_entry_type_1 === entryType
  ) {
    return [__ntsc_perf_entry_obj_0(), __ntsc_perf_entry_obj_1()];
  }
  if (__ntsc_perf_entry_type_0 === entryType) return [__ntsc_perf_entry_obj_0()];
  if (__ntsc_perf_entry_type_1 === entryType) return [__ntsc_perf_entry_obj_1()];
  return [];
}

function __ntsc_perf_get_entries_by_name(
  name: string,
  entryType?: string,
): __NtscPerformanceEntry[] {
  if (entryType) {
    return __ntsc_perf_get_entries_by_type(entryType);
  }
  if (__ntsc_perf_entry_count <= 0) return [];
  if (__ntsc_perf_entry_count === 1) {
    return __ntsc_perf_entry_name_0 === name
      ? [__ntsc_perf_entry_obj_0()]
      : [];
  }
  if (
    __ntsc_perf_entry_name_0 === name &&
    __ntsc_perf_entry_name_1 === name
  ) {
    return [__ntsc_perf_entry_obj_0(), __ntsc_perf_entry_obj_1()];
  }
  if (__ntsc_perf_entry_name_0 === name) return [__ntsc_perf_entry_obj_0()];
  if (__ntsc_perf_entry_name_1 === name) return [__ntsc_perf_entry_obj_1()];
  return [];
}

function __ntsc_perf_api_mark(name: string) {
  const t = __ntsc_perf_now_value();
  __ntsc_perf_set_mark(name, t);
  __ntsc_perf_push_entry(name, "mark", t, 0);
}

function __ntsc_perf_api_measure(
  name: string,
  startMark?: string,
  endMark?: string,
) {
  let start = 0;
  if (startMark) {
    const foundStart = __ntsc_perf_find_mark(startMark);
    if (__ntsc_number_ge_native(foundStart, 0)) start = foundStart;
  }
  let end = __ntsc_perf_now_value();
  if (endMark) {
    const foundEnd = __ntsc_perf_find_mark(endMark);
    if (__ntsc_number_ge_native(foundEnd, 0)) end = foundEnd;
  }
  __ntsc_perf_push_entry(
    name,
    "measure",
    start,
    __ntsc_number_sub_native(end, start),
  );
}

function __ntsc_perf_api_clear_marks(name?: string) {
  if (!name) {
    __ntsc_perf_mark_count = 0;
    __ntsc_perf_mark_name_0 = "";
    __ntsc_perf_mark_name_1 = "";
    return;
  }
  if (__ntsc_perf_mark_name_0 === name) __ntsc_perf_mark_name_0 = "";
  if (__ntsc_perf_mark_name_1 === name) __ntsc_perf_mark_name_1 = "";
}

function __ntsc_perf_api_clear_measures(_name?: string) {
  __ntsc_perf_entry_count = 0;
}

function __ntsc_perf_api_get_entries(): __NtscPerformanceEntry[] {
  return __ntsc_perf_get_entries_all();
}

function __ntsc_perf_api_get_entries_by_type(
  entryType: string,
): __NtscPerformanceEntry[] {
  return __ntsc_perf_get_entries_by_type(entryType);
}

function __ntsc_perf_api_get_entries_by_name(
  name: string,
  entryType?: string,
): __NtscPerformanceEntry[] {
  return __ntsc_perf_get_entries_by_name(name, entryType);
}

function __ntsc_perf_observe(_options?: unknown) {
  __ntsc_perf_observer_active = 1;
}

function __ntsc_perf_disconnect() {
  __ntsc_perf_observer_active = 0;
  __ntsc_perf_observer_cb = undefined;
  __ntsc_perf_observer_ref = undefined;
}

function __ntsc_perf_take_records(): __NtscPerformanceEntry[] {
  return __ntsc_perf_get_entries_all();
}

function __ntsc_perf_list_get_entries(): __NtscPerformanceEntry[] {
  return __ntsc_perf_get_entries_all();
}

function __ntsc_perf_list_get_entries_by_type(
  entryType: string,
): __NtscPerformanceEntry[] {
  return __ntsc_perf_get_entries_by_type(entryType);
}

function __ntsc_perf_list_get_entries_by_name(
  name: string,
  entryType?: string,
): __NtscPerformanceEntry[] {
  return __ntsc_perf_get_entries_by_name(name, entryType);
}

export function PerformanceObserver(
  callback: (list: __NtscPerformanceList, observer: unknown) => void,
) {
  __ntsc_perf_observer_cb = callback;
  const observer = {
    observe: __ntsc_perf_observe,
    disconnect: __ntsc_perf_disconnect,
    takeRecords: __ntsc_perf_take_records,
  };
  __ntsc_perf_observer_ref = observer;
  return observer;
}

export function __ntsc_performance_tick() {
  if (__ntsc_perf_notify_pending === 0) return;
  __ntsc_perf_notify_pending = 0;
  if (__ntsc_perf_observer_active === 0) return;
  if (!__ntsc_perf_observer_cb) return;
  const list: __NtscPerformanceList = {
    getEntries: __ntsc_perf_list_get_entries,
    getEntriesByType: __ntsc_perf_list_get_entries_by_type,
    getEntriesByName: __ntsc_perf_list_get_entries_by_name,
  };
  __ntsc_perf_observer_cb(list, __ntsc_perf_observer_ref);
}

function __ntsc_perf_api_now() {
  return __ntsc_perf_now_value();
}

export const performance: __NtscPerformanceObject = {
  now: __ntsc_perf_api_now,
  timeOrigin: __ntsc_perf_time_origin,
  mark: __ntsc_perf_api_mark,
  measure: __ntsc_perf_api_measure,
  clearMarks: __ntsc_perf_api_clear_marks,
  clearMeasures: __ntsc_perf_api_clear_measures,
  getEntries: __ntsc_perf_api_get_entries,
  getEntriesByType: __ntsc_perf_api_get_entries_by_type,
  getEntriesByName: __ntsc_perf_api_get_entries_by_name,
};
