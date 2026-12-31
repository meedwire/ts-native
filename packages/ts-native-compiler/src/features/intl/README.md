# native:intl

`Intl` and the `toLocale…String` of a number and of a `Date`, over tables of its own. A program carries the languages, the currencies and the patterns that it names, and
nothing of the others; a program that uses none of this is the same, byte for byte.

## Where each thing is

| File | What it does |
|---|---|
| `data.ts` | the tables, written by `scripts/generate/gen-intl-tables.ts`; only the compiler reads them |
| `tables.ts` | their types |
| `calls.ts` | each use of `Intl` and the call of the runtime that it becomes; the checks and the lowering both ask here |
| `plan.ts`, `locales.ts` | how options and languages are read from the source, and the refusals |
| `number.ts` | the options of `Intl.NumberFormat` and of `toLocaleString` |
| `runtime/number.ts`, `runtime/number-raw.ts` | the formatter: the digits come from `runtime/number-format.ts` of `features/globals`, and one pass writes the text |
| `date.ts` | the options of `Intl.DateTimeFormat` and of the three `toLocale…String` of a `Date` |
| `runtime/date.ts`, `runtime/date-raw.ts` | the formatter: the fields come from the day and the second of the day, and one pass writes the text |
| `runtime/instant.ts` | a value that may be a `Date` or a number, and `format` read as a function; woven only then |
| `runtime/zone.ts`, `runtime/zone-raw.ts`, `runtime/zone-rules.*.ts` | the clock of a zone by its name; woven only when a call has a `timeZone` that is not `"UTC"` |
| `words.ts` | the options of `Intl.PluralRules`, `Intl.RelativeTimeFormat` and `Intl.ListFormat` |
| `runtime/plural.ts`, `runtime/relative.ts`, `runtime/relative-raw.ts`, `runtime/list.ts` | the three of them; the number inside a relative time is of `runtime/number.ts` |
| `names.ts`, `names-data.ts` | the options of `Intl.Collator` and of `Intl.DisplayNames`, and the names of each language, from the same generator |
| `runtime/collator.ts` | `Intl.Collator`, over `localeCompare` of `features/string`: the object has only its `compare` |
| `runtime/spanish.ts`, `runtime/spanish-raw.ts`, `runtime/collator-spanish.ts` | the order where ñ is a letter; woven only when a call names `es` |
| `runtime/names.ts`, `runtime/language-names.ts` | `Intl.DisplayNames`: a search in the list of the call; the second one, only for `type: "language"`, puts a script and a region in brackets |
| `runtime/locale.ts`, `runtime/system-locale.*.ts` | the language of a call without one; woven only when there is such a call |

## The form

The options and the languages are known when compiling, so the compiler joins both into one text, the **form**: one line for each language (and currency) that the
call may have, with the pieces that go around the digits, each piece after a byte that says its part (`currency`, `group`, …). `new` finds its line once; `format`
walks it and allocates only the text it gives. `toLocaleString` keeps the last formatters, so a call in a loop does not find the line again.

For a date the line is the whole pattern of the call: a byte for each part, a letter for the field, and the names of the months, of the days or of AM and PM only
where the pattern has them. `date.ts` picks it from the patterns that the generator kept for each set of fields.

The category of a number is looked up: 204 digits say it for each number under 100, for the last two digits of a larger one, for whole millions and for what has
digits after the point. The generator checks that they answer as `Intl` does for 150 thousand numbers of each language, and stops when a language needs more.

A language comes from a literal or from the type (`"pt-BR" | "en-US"`). Without one, the form has every language that the program names anywhere, and the
runtime picks the one of the system, else another of the same language, else the first that the program names. The system says it in `LC_ALL`, `LC_MESSAGES`
and `LANG` (Linux and macOS), in the list of the person (macOS without those, iOS), in `persist.sys.locale` (Android) or in `GetUserDefaultLocaleName` (Windows).

## The clock of a zone

No rule of a zone is in the program: the file is of the system (`zone-rules.*.ts` says where), it is read on the first use and stays in memory as it is, and each answer
is a search in it (`zone-raw.ts`: the moments of the file, then the rule at its end). On Windows, that has no such file, its own ICU answers. A name that the system does
not know throws a `RangeError`: there is no guess.

## One more language

Add its name to `LOCALES` in the generator and run it. It asks `Intl` of Node, checks the answers against Bun and refuses what the two do not agree on. The data is
of the CLDR, under the licence in `features/string/runtime/LICENSE-Unicode.txt`.

Checked against Node: `language_intl_number`, `language_number_locale`, `language_intl_date`, `language_intl_words`, `language_intl_names` (+`_o2`). The refusals: `intl.test.ts`.
