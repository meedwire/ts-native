/**
 * Windows OS boundary for x86_64 shared assembly. The compiler's private
 * convention is SysV; clang generates every transition to Microsoft x64 ABI,
 * including shadow space, argument shuffles and nonvolatile register saves.
 * No POSIX emulation or alternate TypeScript runtime is involved.
 */
#define WIN32_LEAN_AND_MEAN
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <io.h>

// Generated SysV code keeps pending temporaries on the machine stack, so calls into these adapters are
// not 16-byte aligned. The CRT and kernel32 use aligned SSE stores (ucrtbase `__stdio_common_vsprintf`
// faults otherwise): every adapter realigns its own stack on entry.
#define INTERNAL __attribute__((sysv_abi, force_align_arg_pointer))
#define SYMBOL(name) __asm__(name)

INTERNAL void ntsc_page_alloc(void **out, size_t size) SYMBOL("_ntsc_gc_page_alloc");
INTERNAL void ntsc_page_alloc(void **out, size_t size) {
  *out = VirtualAlloc(NULL, size, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
}
INTERNAL void ntsc_page_free(void *address, size_t size) SYMBOL("_ntsc_gc_page_free");
INTERNAL void ntsc_page_free(void *address, size_t size) {
  (void)size;
  VirtualFree(address, 0, MEM_RELEASE);
}

INTERNAL void ntsc_stack_bounds(uint64_t *out) SYMBOL("_ntsc_gc_query_stack_bounds");
INTERNAL void ntsc_stack_bounds(uint64_t *out) {
  ULONG_PTR low, high;
  uintptr_t marker = (uintptr_t)&low;
  GetCurrentThreadStackLimits(&low, &high);
  out[0] = out[1] = 0;
  if (marker < low || marker >= high) return;
  // Scan only active committed stack, including the caller's register snapshot.
  uintptr_t start = marker > low + 256 ? marker - 256 : low;
  out[0] = high;
  out[1] = high - start;
}

INTERNAL void ntsc_clock(uint64_t *out) SYMBOL("_ntsc_gc_clock_gettime");
INTERNAL void ntsc_clock(uint64_t *out) {
  FILETIME time;
  GetSystemTimePreciseAsFileTime(&time);
  uint64_t ticks = ((uint64_t)time.dwHighDateTime << 32) | time.dwLowDateTime;
  ticks -= UINT64_C(116444736000000000);
  out[0] = ticks / UINT64_C(10000000);
  out[1] = (ticks % UINT64_C(10000000)) * 100;
}

// The clock of `performance`, by the name and the numbers the generated code uses on Darwin: 0 is the time of day, any other the
// monotonic one. Split in seconds and rest: ticks * 10^9 would not fit in 64 bits after some hours.
INTERNAL uint64_t ntsc_clock_ns(int clock) SYMBOL("_clock_gettime_nsec_np");
INTERNAL uint64_t ntsc_clock_ns(int clock) {
  if (clock == 0) {
    uint64_t now[2];
    ntsc_clock(now);
    return now[0] * UINT64_C(1000000000) + now[1];
  }
  LARGE_INTEGER ticks, second;
  QueryPerformanceCounter(&ticks);
  QueryPerformanceFrequency(&second);
  uint64_t count = (uint64_t)ticks.QuadPart, each = (uint64_t)second.QuadPart;
  return count / each * UINT64_C(1000000000) + count % each * UINT64_C(1000000000) / each;
}

// The dates of the generated code, that has the calls and the `struct tm` of Darwin and Linux. The CRT refuses what is before 1970 and
// has no `strptime`, so the calendar is made here, and the time zone comes from kernel32 with the rules of each year.
typedef struct { int sec, min, hour, day, month, year, weekday, yearday, summer, unused; int64_t offset; const char *zone; } ntsc_tm;

static int64_t days_of(int64_t year, int64_t month, int64_t day) {
  year += month / 12;
  month %= 12;
  if (month < 0) { month += 12; year -= 1; }
  // From March, so that the leap day is the last one of the year.
  const int64_t from = month >= 2 ? month - 2 : month + 10, count = month >= 2 ? year : year - 1;
  const int64_t era = (count >= 0 ? count : count - 399) / 400, rest = count - era * 400;
  return era * 146097 + rest * 365 + rest / 4 - rest / 100 + (from * 153 + 2) / 5 + day - 1 - 719468;
}
static int64_t seconds_of(const ntsc_tm *t) {
  return days_of((int64_t)t->year + 1900, t->month, t->day) * 86400 + (int64_t)t->hour * 3600 + (int64_t)t->min * 60 + t->sec;
}
static void civil_of(int64_t time, ntsc_tm *t) {
  int64_t days = time / 86400, rest = time % 86400;
  if (rest < 0) { rest += 86400; days -= 1; }
  const int64_t moved = days + 719468, era = (moved >= 0 ? moved : moved - 146096) / 146097, in = moved - era * 146097;
  const int64_t years = (in - in / 1460 + in / 36524 - in / 146096) / 365, at = in - (365 * years + years / 4 - years / 100), from = (5 * at + 2) / 153;
  const int64_t month = from < 10 ? from + 2 : from - 10, year = era * 400 + years + (month < 2 ? 1 : 0);
  t->sec = (int)(rest % 60); t->min = (int)(rest / 60 % 60); t->hour = (int)(rest / 3600);
  t->day = (int)(at - (153 * from + 2) / 5 + 1); t->month = (int)month; t->year = (int)(year - 1900);
  t->weekday = (int)(((days + 4) % 7 + 7) % 7);
  t->yearday = (int)(days - days_of(year, 0, 1));
  t->summer = 0;
  t->offset = 0;
  t->zone = "UTC";
}
static SYSTEMTIME system_of(const ntsc_tm *t) {
  return (SYSTEMTIME){ (WORD)(t->year + 1900), (WORD)(t->month + 1), (WORD)t->weekday, (WORD)t->day, (WORD)t->hour, (WORD)t->min, (WORD)t->sec, 0 };
}
static int64_t seconds_of_system(const SYSTEMTIME *s) {
  const ntsc_tm t = { .sec = s->wSecond, .min = s->wMinute, .hour = s->wHour, .day = s->wDay, .month = s->wMonth - 1, .year = s->wYear - 1900 };
  return seconds_of(&t);
}
// Seconds to add to `time` for the other clock, of the zone or of UTC. The rules only go from 1601 to 30827: beyond, those of the edge.
static int64_t zone_of(int64_t time, int to_utc) {
  const int64_t first = INT64_C(-11644387200), last = INT64_C(910670515199);
  ntsc_tm t;
  time = time < first ? first : time > last ? last : time;
  civil_of(time, &t);
  const SYSTEMTIME from = system_of(&t);
  SYSTEMTIME to;
  const BOOL done = to_utc ? TzSpecificLocalTimeToSystemTimeEx(NULL, &from, &to) : SystemTimeToTzSpecificLocalTimeEx(NULL, &from, &to);
  return done ? seconds_of_system(&to) - time : 0;
}

INTERNAL int ntsc_gettimeofday(int64_t *out, void *zone) SYMBOL("_gettimeofday");
INTERNAL int ntsc_gettimeofday(int64_t *out, void *zone) {
  uint64_t now[2];
  (void)zone;
  ntsc_clock(now);
  out[0] = (int64_t)now[0];
  out[1] = (int64_t)(now[1] / 1000);
  return 0;
}
INTERNAL ntsc_tm *ntsc_gmtime(const int64_t *time, ntsc_tm *out) SYMBOL("_gmtime_r");
INTERNAL ntsc_tm *ntsc_gmtime(const int64_t *time, ntsc_tm *out) { civil_of(*time, out); return out; }
INTERNAL ntsc_tm *ntsc_localtime(const int64_t *time, ntsc_tm *out) SYMBOL("_localtime_r");
INTERNAL ntsc_tm *ntsc_localtime(const int64_t *time, ntsc_tm *out) {
  const int64_t offset = zone_of(*time, 0);
  civil_of(*time + offset, out);
  out->offset = offset;
  out->zone = offset == 0 ? "UTC" : "";
  return out;
}
INTERNAL int64_t ntsc_timegm(ntsc_tm *t) SYMBOL("_timegm");
INTERNAL int64_t ntsc_timegm(ntsc_tm *t) { return seconds_of(t); }
INTERNAL int64_t ntsc_mktime(ntsc_tm *t) SYMBOL("_mktime");
INTERNAL int64_t ntsc_mktime(ntsc_tm *t) { const int64_t time = seconds_of(t); return time + zone_of(time, 1); }

static const char *const ntsc_days[] = { "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat" };
static const char *const ntsc_months[] = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" };
// The formats the date runtime writes, in English whatever the language of the system. `%Z` is the offset, as Darwin does where the zone has no letters.
INTERNAL size_t ntsc_strftime(char *out, size_t room, const char *format, const ntsc_tm *t) SYMBOL("_strftime");
INTERNAL size_t ntsc_strftime(char *out, size_t room, const char *format, const ntsc_tm *t) {
  size_t at = 0;
  const int64_t minutes = (t->offset < 0 ? -t->offset : t->offset) / 60;
  const char sign = t->offset < 0 ? '-' : '+';
  const int twelve = t->hour % 12 == 0 ? 12 : t->hour % 12;
  for (; *format; format += 1) {
    char part[32] = { *format, 0 };
    if (*format == '%') {
      format += 1;
      const int bare = *format == '-';
      const char *two = bare ? "%d" : "%02d";
      if (bare) format += 1;
      switch (*format) {
        case 'Y': snprintf(part, sizeof part, "%04d", t->year + 1900); break;
        case 'm': snprintf(part, sizeof part, two, t->month + 1); break;
        case 'd': snprintf(part, sizeof part, two, t->day); break;
        case 'H': snprintf(part, sizeof part, two, t->hour); break;
        case 'I': snprintf(part, sizeof part, two, twelve); break;
        case 'M': snprintf(part, sizeof part, two, t->min); break;
        case 'S': snprintf(part, sizeof part, two, t->sec); break;
        case 'p': snprintf(part, sizeof part, "%s", t->hour < 12 ? "AM" : "PM"); break;
        case 'a': snprintf(part, sizeof part, "%s", ntsc_days[t->weekday % 7]); break;
        case 'b': snprintf(part, sizeof part, "%s", ntsc_months[t->month % 12]); break;
        case 'z': snprintf(part, sizeof part, "%c%02d%02d", sign, (int)(minutes / 60), (int)(minutes % 60)); break;
        case 'Z':
          if (t->offset == 0) snprintf(part, sizeof part, "UTC");
          else if (minutes % 60 == 0) snprintf(part, sizeof part, "%c%02d", sign, (int)(minutes / 60));
          else snprintf(part, sizeof part, "%c%02d%02d", sign, (int)(minutes / 60), (int)(minutes % 60));
          break;
        default: return 0;
      }
    }
    const size_t length = strlen(part);
    if (at + length >= room) return 0;
    memcpy(out + at, part, length);
    at += length;
  }
  out[at] = 0;
  return at;
}
// Numbers, letters and the fields of an ISO date. Returns where it stopped, or NULL.
INTERNAL const char *ntsc_strptime(const char *text, const char *format, ntsc_tm *t) SYMBOL("_strptime");
INTERNAL const char *ntsc_strptime(const char *text, const char *format, ntsc_tm *t) {
  for (; *format; format += 1) {
    if (*format != '%') {
      if (*text != *format) return NULL;
      text += 1;
      continue;
    }
    format += 1;
    const int most = *format == 'Y' ? 4 : 2;
    int value = 0, digits = 0;
    for (; digits < most && *text >= '0' && *text <= '9'; digits += 1, text += 1) value = value * 10 + *text - '0';
    if (digits == 0) return NULL;
    switch (*format) {
      case 'Y': t->year = value - 1900; break;
      case 'm': if (value < 1 || value > 12) return NULL; t->month = value - 1; break;
      case 'd': if (value < 1 || value > 31) return NULL; t->day = value; break;
      case 'H': if (value > 23) return NULL; t->hour = value; break;
      case 'M': if (value > 59) return NULL; t->min = value; break;
      case 'S': if (value > 60) return NULL; t->sec = value; break;
      default: return NULL;
    }
  }
  return text;
}

INTERNAL void *ntsc_memcpy(void *dst, const void *src, size_t size) SYMBOL("_memcpy");
INTERNAL void *ntsc_memcpy(void *dst, const void *src, size_t size) { return memcpy(dst, src, size); }
INTERNAL void *ntsc_memmove(void *dst, const void *src, size_t size) SYMBOL("_memmove");
INTERNAL void *ntsc_memmove(void *dst, const void *src, size_t size) { return memmove(dst, src, size); }
INTERNAL void *ntsc_memset(void *dst, int value, size_t size) SYMBOL("_memset");
INTERNAL void *ntsc_memset(void *dst, int value, size_t size) { return memset(dst, value, size); }
INTERNAL size_t ntsc_strlen(const char *value) SYMBOL("_strlen");
INTERNAL size_t ntsc_strlen(const char *value) { return strlen(value); }
INTERNAL int ntsc_strcmp(const char *a, const char *b) SYMBOL("_strcmp");
INTERNAL int ntsc_strcmp(const char *a, const char *b) { return strcmp(a, b); }
INTERNAL char *ntsc_strcpy(char *dst, const char *src) SYMBOL("_strcpy");
INTERNAL char *ntsc_strcpy(char *dst, const char *src) { return strcpy(dst, src); }

// The only generated checked-format call has one f64 argument (%g).
// A fixed signature avoids passing an incompatible SysV va_list to the CRT.
INTERNAL int ntsc_number_format(char *out, size_t size, int flag, size_t object_size, const char *format, double value) SYMBOL("___snprintf_chk");
INTERNAL int ntsc_number_format(char *out, size_t size, int flag, size_t object_size, const char *format, double value) {
  (void)flag; (void)object_size;
  return snprintf(out, size, format, value);
}

INTERNAL int ntsc_write(int fd, const void *buffer, unsigned int size) SYMBOL("_write");
INTERNAL int ntsc_write(int fd, const void *buffer, unsigned int size) { DWORD written = 0;
  HANDLE handle = GetStdHandle(fd == 2 ? STD_ERROR_HANDLE : STD_OUTPUT_HANDLE);
  return WriteFile(handle, buffer, size, &written, NULL) ? (int)written : -1; }

// `foreign.lib("c").fn("write")`, in the ABI of the system. Without this the old name of the CRT, an alias of `_write`, would be
// the function above, that takes its arguments in other registers.
int ntsc_c_write(int fd, const void *buffer, unsigned int size) SYMBOL("write");
int ntsc_c_write(int fd, const void *buffer, unsigned int size) { return ntsc_write(fd, buffer, size); }

// FFI cleanup frees CRT-owned conversion buffers through the private ABI.
INTERNAL void ntsc_free(void *value) SYMBOL("_free");
INTERNAL void ntsc_free(void *value) { free(value); }
INTERNAL void *ntsc_malloc(size_t size) SYMBOL("_malloc");
INTERNAL void *ntsc_malloc(size_t size) { return malloc(size); }

// Private-ABI libc entries the generated runtime calls by name (`call _puts`, `call _strtol`, `call _abort`).
INTERNAL int ntsc_puts(const char *value) SYMBOL("_puts");
INTERNAL int ntsc_puts(const char *value) { return puts(value); }
INTERNAL long ntsc_strtol(const char *value, char **end, int base) SYMBOL("_strtol");
INTERNAL long ntsc_strtol(const char *value, char **end, int base) { return strtol(value, end, base); }
INTERNAL void ntsc_abort(void) SYMBOL("_abort");
INTERNAL void ntsc_abort(void) { abort(); }

// Self-hosted GC exports. TypeScript hosts and typed FFI declarations name them by the plain C
// symbol (`foreign.lib("c").fn("ntsc_gc_collect")`), and a typed FFI call uses the Microsoft x64
// convention. The GC kernel itself keeps the private SysV `_ntsc_gc_*` bodies, so each plain
// symbol is a Microsoft entry that forwards to its private body (raw scalars in, raw scalar out).
#define GC_FORWARD0(name) \
  INTERNAL uint64_t name##_private(void) SYMBOL("_" #name); \
  __declspec(dllexport) uint64_t name(void) { return name##_private(); }
#define GC_FORWARD1(name) \
  INTERNAL uint64_t name##_private(uint64_t value) SYMBOL("_" #name); \
  __declspec(dllexport) uint64_t name(uint64_t value) { return name##_private(value); }
#define GC_FORWARD2(name) \
  INTERNAL uint64_t name##_private(uint64_t first, uint64_t second) SYMBOL("_" #name); \
  __declspec(dllexport) uint64_t name(uint64_t first, uint64_t second) { return name##_private(first, second); }
GC_FORWARD0(ntsc_gc_collect)
GC_FORWARD0(ntsc_gc_live_bytes)
GC_FORWARD0(ntsc_gc_phase)
GC_FORWARD0(ntsc_gc_request)
GC_FORWARD1(ntsc_gc_step)
GC_FORWARD2(ntsc_gc_step_still)
GC_FORWARD0(ntsc_gc_trim)
GC_FORWARD0(ntsc_gc_expando_take)
GC_FORWARD1(ntsc_gc_telemetry)
GC_FORWARD1(ntsc_gc_set_cooperative)
GC_FORWARD0(ntsc_gc_last_mark_us)
GC_FORWARD0(ntsc_gc_last_sweep_us)
GC_FORWARD0(ntsc_gc_last_release_us)
GC_FORWARD0(ntsc_gc_last_rebuild_us)
GC_FORWARD0(ntsc_gc_last_root_words)
GC_FORWARD0(ntsc_gc_last_mark_values)
GC_FORWARD0(ntsc_gc_last_marked_allocations)
GC_FORWARD0(ntsc_gc_last_mark_slots)
GC_FORWARD0(ntsc_gc_last_sweep_headers)
GC_FORWARD0(ntsc_gc_last_dead_headers)
GC_FORWARD0(ntsc_gc_last_release_chunks)
GC_FORWARD0(ntsc_gc_last_released_chunks)
GC_FORWARD0(ntsc_gc_last_rebuild_chunks)
GC_FORWARD0(ntsc_gc_last_rebuild_headers)
