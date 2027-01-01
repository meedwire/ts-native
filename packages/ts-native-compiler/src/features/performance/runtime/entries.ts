import {
  __ntsc_number_sub_native,
  __ntsc_perf_append,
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

/** What was measured and not cleared, by `startTime`. */
let __ntsc_perf_entries: __NtscPerformanceEntry[] = [];
/** What came since the observer was last told. Only kept while one observes. */
let __ntsc_perf_news: __NtscPerformanceEntry[] = [];

let __ntsc_perf_observer_active = 0;
/** 1 from an entry on, until the observer is told. */
let __ntsc_perf_notify_pending = 0;
let __ntsc_perf_observer_cb:
  | ((list: __NtscPerformanceList, observer: unknown) => void)
  | undefined = undefined;
let __ntsc_perf_observer_ref: unknown = undefined;

/** The time of the last mark with this name. */
function __ntsc_perf_time_of_mark(name: string): number {
  let i = __ntsc_perf_entries.length - 1;
  while (i >= 0) {
    const entry = __ntsc_perf_entries[i] as __NtscPerformanceEntry;
    if (entry.entryType === "mark" && entry.name === name) return entry.startTime;
    i = i - 1;
  }
  throw new Error("performance.measure: no mark is named " + name);
}

function __ntsc_perf_push_entry(entry: __NtscPerformanceEntry): void {
  // A measure starts before what is already there: it goes to its place.
  __ntsc_perf_append(__ntsc_perf_entries, entry);
  let i = __ntsc_perf_entries.length - 1;
  while (i > 0) {
    const before = __ntsc_perf_entries[i - 1] as __NtscPerformanceEntry;
    if (before.startTime <= entry.startTime) break;
    __ntsc_perf_entries[i] = before;
    i = i - 1;
  }
  __ntsc_perf_entries[i] = entry;
  if (__ntsc_perf_observer_active === 0) return;
  __ntsc_perf_append(__ntsc_perf_news, entry);
  __ntsc_perf_notify_pending = 1;
}

function __ntsc_perf_pick(
  from: __NtscPerformanceEntry[],
  name: string | undefined,
  entryType: string | undefined,
): __NtscPerformanceEntry[] {
  const out: __NtscPerformanceEntry[] = [];
  let i = 0;
  while (i < from.length) {
    const entry = from[i] as __NtscPerformanceEntry;
    if ((name === undefined || entry.name === name) && (entryType === undefined || entry.entryType === entryType)) __ntsc_perf_append(out, entry);
    i = i + 1;
  }
  return out;
}

function __ntsc_perf_clear(entryType: string, name: string | undefined): void {
  const left: __NtscPerformanceEntry[] = [];
  let i = 0;
  while (i < __ntsc_perf_entries.length) {
    const entry = __ntsc_perf_entries[i] as __NtscPerformanceEntry;
    if (entry.entryType !== entryType || (name !== undefined && entry.name !== name)) __ntsc_perf_append(left, entry);
    i = i + 1;
  }
  __ntsc_perf_entries = left;
}

function __ntsc_perf_api_mark(name: string): void {
  __ntsc_perf_push_entry({ name, entryType: "mark", startTime: __ntsc_perf_now_value(), duration: 0 });
}

function __ntsc_perf_api_measure(
  name: string,
  startMark?: string,
  endMark?: string,
): void {
  const end = endMark === undefined ? __ntsc_perf_now_value() : __ntsc_perf_time_of_mark(endMark);
  const start = startMark === undefined ? 0 : __ntsc_perf_time_of_mark(startMark);
  __ntsc_perf_push_entry({ name, entryType: "measure", startTime: start, duration: __ntsc_number_sub_native(end, start) });
}

function __ntsc_perf_api_clear_marks(name?: string): void {
  __ntsc_perf_clear("mark", name);
}

function __ntsc_perf_api_clear_measures(name?: string): void {
  __ntsc_perf_clear("measure", name);
}

function __ntsc_perf_api_get_entries(): __NtscPerformanceEntry[] {
  return __ntsc_perf_pick(__ntsc_perf_entries, undefined, undefined);
}

function __ntsc_perf_api_get_entries_by_type(
  entryType: string,
): __NtscPerformanceEntry[] {
  return __ntsc_perf_pick(__ntsc_perf_entries, undefined, entryType);
}

function __ntsc_perf_api_get_entries_by_name(
  name: string,
  entryType?: string,
): __NtscPerformanceEntry[] {
  return __ntsc_perf_pick(__ntsc_perf_entries, name, entryType);
}

function __ntsc_perf_observe(_options?: unknown): void {
  __ntsc_perf_observer_active = 1;
}

function __ntsc_perf_disconnect(): void {
  __ntsc_perf_observer_active = 0;
  __ntsc_perf_news = [];
  __ntsc_perf_observer_cb = undefined;
  __ntsc_perf_observer_ref = undefined;
}

function __ntsc_perf_take_records(): __NtscPerformanceEntry[] {
  const news = __ntsc_perf_news;
  __ntsc_perf_news = [];
  return news;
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

function __ntsc_perf_notify(): void {
  if (!__ntsc_perf_observer_cb) return;
  const news = __ntsc_perf_take_records();
  if (news.length === 0) return;
  const list: __NtscPerformanceList = {
    getEntries: () => __ntsc_perf_pick(news, undefined, undefined),
    getEntriesByType: (entryType: string) => __ntsc_perf_pick(news, undefined, entryType),
    getEntriesByName: (name: string, entryType?: string) => __ntsc_perf_pick(news, name, entryType),
  };
  __ntsc_perf_observer_cb(list, __ntsc_perf_observer_ref);
}

/** Runs in every loop, those of the allocator included: it allocates nothing before it knows that there is news, and says so first. */
export function __ntsc_performance_tick() {
  if (__ntsc_perf_notify_pending === 0) return;
  __ntsc_perf_notify_pending = 0;
  __ntsc_perf_notify();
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
