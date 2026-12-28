# native:date

`Date` as ECMA-262 defines it, compiled by ntsc: `resolve-pass.ts` rewrites
`new Date(...)`, the statics and every method into `__ntsc_date_*` calls, and
`runtime/index.ts` implements them in TypeScript. `native:fs`, `native:tls` and
`native:crypto` answer with this same `Date`.

## Where the semantics live

Everything a calendar needs is arithmetic, and it is written here in TS:
`MakeTime`/`MakeDay`/`MakeDate`/`TimeClip`, the proleptic Gregorian conversion
(`days_from_civil` / `civil_from_days`), the field accessors, `toISOString`,
`toUTCString`. `runtime/parse.ts` reads the text of a date, token by token, with
V8's rules both for the Date Time String Format and for what goes past it
(`Nov 8, 2026 10:20 PM EST`); a new form is only added when Node reads it.

Calendar field extraction uses Euclidean modulo, whose zero result is always
positive. ECMAScript `%` correctly preserves a negative dividend's zero sign;
the private Date helper canonicalizes that result with one zero branch. This
keeps pre-epoch minutes, seconds and milliseconds at `+0`, without changing
Number remainder or adding allocation, platform calls or a second remainder.

Only two things genuinely need the platform, and only those are native:

| Need | Route |
| --- | --- |
| Current instant | `nowMs()` from `native:time` |
| Local offset at an instant | `localOffsetSeconds()` from `native:time`, read from `tm_gmtoff` |
| Zone-aware local strings | `formatLocal` / `formatDate` / `formatTime` from `native:time` (strftime) |

`native:time` was previously asked to do the calendar too — `strptime` for
parsing, `timegm`/`mktime` for from-parts, `strftime` for ISO. libc cannot carry
those: `strptime` matched exactly four hardcoded layouts (`.000Z` as a literal,
so any other millisecond was rejected), `timegm` answers -1 for anything before
1900 and the caller read that -1 as a time, and `%Y-%m-%dT%H:%M:%S.000Z` printed
the millisecond field as a constant. Those paths are gone.

String work uses the public surface of `native:string` (`stringLength`,
`stringCharCodeAt`, `stringSlice`, `stringFromCharCode`): method syntax is
rewritten by a pass that only reaches the user program.

## Locale strings

`toLocaleString`, `toLocaleDateString` and `toLocaleTimeString` answer in the
en-US shape (`3/10/2024`, `9:34:56 AM`) on every host and under every `LANG`.
The exact answer for another locale is a CLDR table, which lives in ICU and is
not linked here; reading the platform locale instead would mean naming the
`LC_*` constants, and those differ between macOS, glibc and bionic — a silent
wrong answer on the device is worse than a documented one. A small-icu build of
node makes the same trade. Format receipts from the field getters, which are
exact in every zone.

## Coercion

Typed TS uses `+a - +b` for elapsed time: the unary operators request the numeric
primitive before arithmetic, since a Date is not a number. `a < b`, `+a` and `-a`
also take the numeric primitive of a Date; `a + b`
and a template substitution take the string one. The resolve pass inserts the
`valueOf`/`toString` call, because the operators themselves see an object.
Without it `end - start` computed on a heap pointer and answered a small
negative number, silently.

## What still diverges from V8/JSC

`toString()` and `toTimeString()` name the zone with the abbreviation libc
reports (`-03`, `CET`, `IST`). ECMA-262 asks for the CLDR long name ("Brasilia
Standard Time"), which lives in ICU and is not linked. UTC is spelled out by the
runtime, so `TZ=UTC` output still matches byte for byte.

## 32-bit targets

The feature builds for armeabi-v7a. Two things there are not what they are on a
64-bit host, and both are handled in the emitter:

- `long tm_gmtoff` sits at byte 36, not 40, and is four bytes wide;
- `time_t` is 32 bits, so an instant outside 1901-2038 is saturated before it
  reaches libc. Local time at those extremes answers with the offset of the
  nearest representable instant instead of with a truncated, unrelated one. Every
  other operation — the whole UTC side, parsing, ISO output — is arithmetic and
  carries no such limit.

Until this change no `native:date` program built for armv7 at all: the date path
asked the assembler for a fifth argument register, and AAPCS32 has four.

## Performance

Per operation on the host (best of five, 20k iterations, `TZ=America/Sao_Paulo`):
field reads and construction match the previous libc-backed implementation, and
`toISOString` costs about 2us against roughly 1us before — for output that now
carries the millisecond. Reading several fields of one date is one calendar
conversion and one offset query, not one of each per field.

## Tests

- `bun run check:date:parity` — 277 cases run as native programs and again on
  bun and node, across six zones (1372 comparisons). Deliberate divergences are
  listed in `KNOWN_DIVERGENCES` inside the script.
- `fixtures/checks/date/*.ts` — the same contract as assertions in the feature
  matrix (`date_parse_contract`, `date_time_value_contract`,
  `date_string_output_contract`, `date_coercion_contract`, `date_local_contract`).
  The local contract checks zero field reciprocals before the epoch, so `-0`
  cannot pass an ordinary zero equality unnoticed.

Run the parity suite under a zone with a half-hour offset and southern-hemisphere
DST (`--tz=Australia/Lord_Howe`) when touching local time: nearly every defect
this suite has caught was invisible under `TZ=UTC`.
